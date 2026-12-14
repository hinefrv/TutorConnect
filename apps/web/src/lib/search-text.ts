const LOCATION_ALIAS_GROUPS: Array<{
  triggers: string[];
  expansion: string;
}> = [
  {
    triggers: ["ho chi minh", "tp hcm", "tphcm", "hcm", "sai gon", "saigon"],
    expansion: "tp ho chi minh thanh pho ho chi minh tp hcm tphcm hcm sai gon saigon",
  },
  {
    triggers: ["ha noi", "hanoi", "hn"],
    expansion: "ha noi hanoi tp ha noi thanh pho ha noi hn",
  },
  {
    triggers: ["da nang", "danang"],
    expansion: "da nang danang tp da nang thanh pho da nang",
  },
  {
    triggers: ["hai phong", "haiphong"],
    expansion: "hai phong haiphong tp hai phong thanh pho hai phong",
  },
  {
    triggers: ["can tho", "cantho"],
    expansion: "can tho cantho tp can tho thanh pho can tho",
  },
];

export function normalizeSearchText(value: string | null | undefined) {
  return (value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function expandSearchAliases(normalizedText: string) {
  if (!normalizedText) return "";
  const padded = ` ${normalizedText} `;
  const additions: string[] = [];

  for (const group of LOCATION_ALIAS_GROUPS) {
    if (group.triggers.some((trigger) => padded.includes(` ${trigger} `))) {
      additions.push(group.expansion);
    }
  }

  return additions.length ? `${normalizedText} ${additions.join(" ")}` : normalizedText;
}

export function searchTokens(value: string | null | undefined) {
  const normalized = normalizeSearchText(value);
  return normalized ? normalized.split(" ").filter(Boolean) : [];
}

export function matchesSearchTokens(value: string, tokens: string[]) {
  if (!tokens.length) return true;
  const normalized = expandSearchAliases(normalizeSearchText(value));
  return tokens.every((token) => normalized.includes(token));
}

export function createSearchMatcher(query: string | null | undefined) {
  const tokens = searchTokens(query);
  return (value: string) => matchesSearchTokens(value, tokens);
}
