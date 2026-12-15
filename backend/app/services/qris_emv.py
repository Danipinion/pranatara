from dataclasses import dataclass


class QrisParseError(ValueError):
    """Raised when an EMVCo QRIS payload is malformed or fails CRC16 verification."""


@dataclass
class ParsedQrisInfo:
    normalized_payload: str
    merchant_name: str
    merchant_city: str | None
    nmid: str | None
    acquirer: str | None
    original_type: str  # "static" | "dynamic" | "unknown"
    original_amount: int | None
    country_code: str | None
    currency: str | None


ACQUIRER_FRIENDLY_NAMES: dict[str, str] = {
    "COM.NOBUBANK.WWW": "Nobu Bank",
    "ID.CO.GOPAY.WWW": "GoPay / Gojek",
    "ID.CO.SHOPEE.WWW": "ShopeePay",
    "ID.DANA.WWW": "DANA",
    "ID.CO.OVO.WWW": "OVO",
    "ID.LINKAJA.WWW": "LinkAja",
    "ID.CO.BRI.WWW": "BRI",
    "ID.CO.BANKMANDIRI.WWW": "Bank Mandiri",
    "ID.CO.BCA.WWW": "BCA",
    "ID.CO.BNI.WWW": "BNI",
    "ID.CO.CIMBNIAGA.WWW": "CIMB Niaga",
    "ID.CO.PERMATA.WWW": "PermataBank",
    "ID.CO.BTN.WWW": "BTN",
    "ID.CO.BSI.WWW": "BSI",
    "ID.CO.QRIS.WWW": "QRIS Nasional",
}


def compute_qris_crc16(payload_with_6304: str) -> str:
    """Compute EMVCo CRC-16/CCITT-FALSE (init 0xFFFF, poly 0x1021) over UTF-8 bytes."""
    crc = 0xFFFF
    for byte in payload_with_6304.encode("utf-8"):
        crc ^= byte << 8
        for _ in range(8):
            if crc & 0x8000:
                crc = ((crc << 1) ^ 0x1021) & 0xFFFF
            else:
                crc = (crc << 1) & 0xFFFF
    return f"{crc:04X}"


def parse_tlv_fields(raw: str, *, min_length: int = 12) -> list[tuple[str, str]]:
    """Parse an EMVCo TLV string into ordered (tag, value) pairs."""
    text = (raw or "").strip()
    if len(text) < min_length:
        raise QrisParseError("Kode QRIS terlalu pendek atau tidak lengkap.")

    fields: list[tuple[str, str]] = []
    idx = 0
    total = len(text)
    while idx < total:
        if idx + 4 > total:
            raise QrisParseError("Struktur kode QRIS tidak valid atau terpotong.")
        tag = text[idx : idx + 2]
        len_str = text[idx + 2 : idx + 4]
        if not (tag.isdigit() and len_str.isdigit()):
            raise QrisParseError("Format tag QRIS tidak dikenali.")
        length = int(len_str)
        val_start = idx + 4
        val_end = val_start + length
        if val_end > total:
            raise QrisParseError("Panjang data di dalam kode QRIS tidak sesuai.")
        value = text[val_start:val_end]
        fields.append((tag, value))
        idx = val_end

    return fields


def serialize_tlv_fields(fields: list[tuple[str, str]]) -> str:
    """Serialize ordered (tag, value) pairs back into an EMVCo TLV string."""
    parts: list[str] = []
    for tag, value in fields:
        if len(value) > 99:
            raise QrisParseError(f"Nilai tag QRIS {tag} melebihi batas 99 karakter.")
        parts.append(f"{tag}{len(value):02d}{value}")
    return "".join(parts)


def _format_acquirer_label(raw_guid: str | None) -> str | None:
    if not raw_guid:
        return None
    upper = raw_guid.strip().upper()
    if upper in ACQUIRER_FRIENDLY_NAMES:
        return ACQUIRER_FRIENDLY_NAMES[upper]
    # Trim standard domain affixes for readability
    cleaned = upper.removeprefix("ID.CO.").removeprefix("COM.").removeprefix("ID.")
    cleaned = cleaned.removesuffix(".WWW")
    return cleaned or upper


def parse_and_validate_qris(raw_payload: str) -> ParsedQrisInfo:
    """Parse, CRC-verify, and extract merchant metadata from an EMVCo QRIS string."""
    text = (raw_payload or "").strip()
    fields = parse_tlv_fields(text)

    if not fields or fields[0][0] != "00" or fields[0][1] != "01":
        raise QrisParseError("Kode yang dimasukkan bukan QRIS berstandar resmi.")

    if fields[-1][0] != "63" or len(fields[-1][1]) != 4:
        raise QrisParseError("Kode QRIS tidak memiliki checksum (CRC) yang valid.")

    expected_crc = compute_qris_crc16(text[:-4])
    actual_crc = fields[-1][1].upper()
    if expected_crc != actual_crc:
        raise QrisParseError(
            "Checksum kode QRIS tidak cocok. Pastikan gambar atau teks QRIS tidak rusak."
        )

    tag_map: dict[str, str] = {}
    for tag, val in fields:
        if tag not in tag_map:
            tag_map[tag] = val

    merchant_name = (tag_map.get("59") or "").strip()
    if not merchant_name:
        raise QrisParseError("Nama merchant pada QRIS (tag 59) tidak ditemukan.")

    has_merchant_account = any(26 <= int(tag) <= 51 for tag, _ in fields if tag.isdigit())
    if not has_merchant_account:
        raise QrisParseError("Data akun merchant QRIS tidak ditemukan.")

    point_of_initiation = tag_map.get("01", "")
    if point_of_initiation == "11":
        original_type = "static"
    elif point_of_initiation == "12":
        original_type = "dynamic"
    else:
        original_type = "unknown"

    original_amount: int | None = None
    raw_amt = (tag_map.get("54") or "").strip()
    if raw_amt:
        try:
            original_amount = int(float(raw_amt))
        except ValueError:
            original_amount = None

    nmid: str | None = None
    acquirer_raw: str | None = None
    for tag, val in fields:
        if not tag.isdigit():
            continue
        tnum = int(tag)
        if not (26 <= tnum <= 51):
            continue
        try:
            subfields = parse_tlv_fields(val, min_length=4)
        except QrisParseError:
            continue
        submap = {st: sv for st, sv in subfields}
        if tnum == 51 and submap.get("02") and not nmid:
            nmid = submap["02"].strip()
        if 26 <= tnum <= 45:
            if submap.get("00") and not acquirer_raw:
                acquirer_raw = submap["00"].strip()
            if submap.get("02") and not nmid:
                nmid = submap["02"].strip()

    return ParsedQrisInfo(
        normalized_payload=text,
        merchant_name=merchant_name,
        merchant_city=(tag_map.get("60") or "").strip() or None,
        nmid=nmid,
        acquirer=_format_acquirer_label(acquirer_raw),
        original_type=original_type,
        original_amount=original_amount,
        country_code=(tag_map.get("58") or "").strip() or None,
        currency=(tag_map.get("53") or "").strip() or None,
    )


def convert_static_qris_to_dynamic(raw_payload: str, amount_idr: int) -> str:
    """Convert a validated EMVCo QRIS into a dynamic QRIS locking the exact IDR amount."""
    amount_int = int(amount_idr)
    if amount_int <= 0:
        raise QrisParseError("Nominal tagihan QRIS harus lebih besar dari Rp0.")

    parsed = parse_and_validate_qris(raw_payload)
    fields = parse_tlv_fields(parsed.normalized_payload)

    # Rebuild TLV tags without CRC (63), updating tag 01 -> "12" and tag 54 -> str(amount_int)
    without_crc = [(tag, val) for tag, val in fields if tag != "63"]
    has_01 = any(tag == "01" for tag, _ in without_crc)
    has_53 = any(tag == "53" for tag, _ in without_crc)
    has_54 = any(tag == "54" for tag, _ in without_crc)

    updated: list[tuple[str, str]] = []
    inserted_01 = False
    inserted_54 = False

    for tag, val in without_crc:
        if tag == "01":
            updated.append(("01", "12"))
            inserted_01 = True
            continue
        if tag == "54":
            updated.append(("54", str(amount_int)))
            inserted_54 = True
            continue

        updated.append((tag, val))
        if tag == "00" and not has_01 and not inserted_01:
            updated.append(("01", "12"))
            inserted_01 = True
        if tag == "53" and not has_54 and not inserted_54:
            updated.append(("54", str(amount_int)))
            inserted_54 = True

    if not inserted_01:
        updated.insert(1 if updated and updated[0][0] == "00" else 0, ("01", "12"))
    if not has_53:
        # Ensure IDR currency code 360 if missing
        insert_idx = next(
            (i for i, (t, _) in enumerate(updated) if t.isdigit() and int(t) > 53),
            len(updated),
        )
        updated.insert(insert_idx, ("53", "360"))
    if not inserted_54:
        insert_idx = next(
            (i + 1 for i, (t, _) in enumerate(updated) if t == "53"),
            len(updated),
        )
        updated.insert(insert_idx, ("54", str(amount_int)))

    body_with_crc_tag = serialize_tlv_fields(updated) + "6304"
    crc = compute_qris_crc16(body_with_crc_tag)
    return body_with_crc_tag + crc
