export interface RegionItem {
  id: string;
  name: string;
}

const REGION_ACRONYMS = new Set(["DKI", "DI", "NAD"]);

export function formatRegionName(raw: string): string {
  return raw
    .split(" ")
    .filter(Boolean)
    .map((word) => {
      const upper = word.toUpperCase();
      if (REGION_ACRONYMS.has(upper)) return upper;
      return word.charAt(0).toUpperCase() + word.slice(1).toLowerCase();
    })
    .join(" ");
}

export async function fetchProvinces(): Promise<RegionItem[]> {
  try {
    const res = await fetch("https://www.emsifa.com/api-wilayah-indonesia/api/provinces.json");
    if (!res.ok) return [];
    const data = (await res.json()) as RegionItem[];
    if (!Array.isArray(data)) return [];
    return data.map((item) => ({ id: item.id, name: formatRegionName(item.name) }));
  } catch {
    return [];
  }
}

export async function fetchRegencies(provinceId: string): Promise<RegionItem[]> {
  if (!provinceId) return [];
  try {
    const res = await fetch(
      `https://www.emsifa.com/api-wilayah-indonesia/api/regencies/${encodeURIComponent(provinceId)}.json`
    );
    if (!res.ok) return [];
    const data = (await res.json()) as RegionItem[];
    if (!Array.isArray(data)) return [];
    return data.map((item) => ({ id: item.id, name: formatRegionName(item.name) }));
  } catch {
    return [];
  }
}
