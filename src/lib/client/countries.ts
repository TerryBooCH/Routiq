const CODES = "AF AL DZ AR AM AU AT AZ BH BD BY BE BT BO BA BW BR BN BG KH CM CA CL CN CO CR HR CU CY CZ DK DO EC EG SV EE ET FJ FI FR GE DE GH GR GT HN HK HU IS IN ID IR IQ IE IL IT JM JP JO KZ KE KW KG LA LV LB LY LT LU MO MY MV MT MU MX MD MC MN ME MA MM NA NP NL NZ NI NG NO OM PK PA PY PE PH PL PT QA RO RU RW SA SN RS SG SK SI ZA KR ES LK SE CH TW TJ TZ TH TN TR TM UG UA AE GB US UY UZ VE VN ZM ZW".split(" ");
let cache: { code: string; name: string }[] | null = null;
export function countries() {
  if (cache) return cache;
  const dn = new Intl.DisplayNames(["en"], { type: "region" });
  cache = CODES.map((code) => ({ code, name: dn.of(code) ?? code })).sort((a, b) => a.name.localeCompare(b.name));
  return cache;
}
export const CURRENCIES = ["SGD", "USD", "EUR", "GBP", "JPY", "AUD", "INR", "THB", "MYR", "IDR", "KRW", "CNY", "HKD", "NZD", "CAD", "CHF", "AED", "VND", "PHP", "TWD"];
