// Reads the place text a photo carries ("Salem" + "Tamil Nadu, India",
// "Oslo, Norway", "Avon" + "CT", "usa") and works out which US state or
// country it is in, using the names the Places map shapes use. Shared by the
// Places page and the server's town lookup (online/geocode.mjs).

export const US_STATES = [
  'Alabama', 'Alaska', 'Arizona', 'Arkansas', 'California', 'Colorado', 'Connecticut', 'Delaware',
  'District of Columbia', 'Florida', 'Georgia', 'Hawaii', 'Idaho', 'Illinois', 'Indiana', 'Iowa', 'Kansas',
  'Kentucky', 'Louisiana', 'Maine', 'Maryland', 'Massachusetts', 'Michigan', 'Minnesota', 'Mississippi',
  'Missouri', 'Montana', 'Nebraska', 'Nevada', 'New Hampshire', 'New Jersey', 'New Mexico', 'New York',
  'North Carolina', 'North Dakota', 'Ohio', 'Oklahoma', 'Oregon', 'Pennsylvania', 'Rhode Island',
  'South Carolina', 'South Dakota', 'Tennessee', 'Texas', 'Utah', 'Vermont', 'Virginia', 'Washington',
  'West Virginia', 'Wisconsin', 'Wyoming',
]
const ABBR =
  'AL AK AZ AR CA CO CT DE DC FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY'.split(' ')

// Other ways people write a country, mapped to the map's own name.
const COUNTRY_ALIASES = {
  usa: 'United States of America', us: 'United States of America', 'u.s.': 'United States of America',
  'u.s.a.': 'United States of America', 'united states': 'United States of America', america: 'United States of America',
  uk: 'United Kingdom', 'u.k.': 'United Kingdom', england: 'United Kingdom', scotland: 'United Kingdom',
  wales: 'United Kingdom', 'northern ireland': 'United Kingdom', britain: 'United Kingdom',
  'great britain': 'United Kingdom', uae: 'United Arab Emirates', dubai: 'United Arab Emirates',
  'czech republic': 'Czechia', holland: 'Netherlands', 'the netherlands': 'Netherlands', burma: 'Myanmar',
  'ivory coast': "Côte d'Ivoire", 'cote d\'ivoire': "Côte d'Ivoire", swaziland: 'eSwatini', eswatini: 'eSwatini',
  'north macedonia': 'Macedonia', 'bosnia and herzegovina': 'Bosnia and Herz.', bosnia: 'Bosnia and Herz.',
  'dominican republic': 'Dominican Rep.', 'democratic republic of the congo': 'Dem. Rep. Congo', 'dr congo': 'Dem. Rep. Congo',
  'central african republic': 'Central African Rep.', 'south sudan': 'S. Sudan', korea: 'South Korea',
  'republic of korea': 'South Korea', 'russian federation': 'Russia', turkiye: 'Turkey', 'türkiye': 'Turkey',
  'solomon islands': 'Solomon Is.', 'falkland islands': 'Falkland Is.', 'equatorial guinea': 'Eq. Guinea',
  'western sahara': 'W. Sahara', 'east timor': 'Timor-Leste', 'viet nam': 'Vietnam', 'hong kong': 'China',
  'new zealand': 'New Zealand',
}
// Indian states and union territories, so "Tamil Nadu" alone still means India.
const INDIA =
  'andhra pradesh|arunachal pradesh|assam|bihar|chhattisgarh|goa|gujarat|haryana|himachal pradesh|jharkhand|karnataka|kerala|madhya pradesh|maharashtra|manipur|meghalaya|mizoram|nagaland|odisha|orissa|punjab|rajasthan|sikkim|tamil nadu|tamilnadu|telangana|tripura|uttar pradesh|uttarakhand|west bengal|delhi|new delhi|puducherry|pondicherry|chandigarh|ladakh|jammu and kashmir|kashmir|lakshadweep|andaman and nicobar islands|dadra and nagar haveli and daman and diu'.split('|')

const fold = (v) =>
  String(v || '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ')

// Country names as the Places map (world-atlas 110m) spells them.
const COUNTRIES = "Fiji|Tanzania|W. Sahara|Canada|United States of America|Kazakhstan|Uzbekistan|Papua New Guinea|Indonesia|Argentina|Chile|Dem. Rep. Congo|Somalia|Kenya|Sudan|Chad|Haiti|Dominican Rep.|Russia|Bahamas|Falkland Is.|Norway|Greenland|Fr. S. Antarctic Lands|Timor-Leste|South Africa|Lesotho|Mexico|Uruguay|Brazil|Bolivia|Peru|Colombia|Panama|Costa Rica|Nicaragua|Honduras|El Salvador|Guatemala|Belize|Venezuela|Guyana|Suriname|France|Ecuador|Puerto Rico|Jamaica|Cuba|Zimbabwe|Botswana|Namibia|Senegal|Mali|Mauritania|Benin|Niger|Nigeria|Cameroon|Togo|Ghana|Côte d'Ivoire|Guinea|Guinea-Bissau|Liberia|Sierra Leone|Burkina Faso|Central African Rep.|Congo|Gabon|Eq. Guinea|Zambia|Malawi|Mozambique|eSwatini|Angola|Burundi|Israel|Lebanon|Madagascar|Palestine|Gambia|Tunisia|Algeria|Jordan|United Arab Emirates|Qatar|Kuwait|Iraq|Oman|Vanuatu|Cambodia|Thailand|Laos|Myanmar|Vietnam|North Korea|South Korea|Mongolia|India|Bangladesh|Bhutan|Nepal|Pakistan|Afghanistan|Tajikistan|Kyrgyzstan|Turkmenistan|Iran|Syria|Armenia|Sweden|Belarus|Ukraine|Poland|Austria|Hungary|Moldova|Romania|Lithuania|Latvia|Estonia|Germany|Bulgaria|Greece|Turkey|Albania|Croatia|Switzerland|Luxembourg|Belgium|Netherlands|Portugal|Spain|Ireland|New Caledonia|Solomon Is.|New Zealand|Australia|Sri Lanka|China|Taiwan|Italy|Denmark|United Kingdom|Iceland|Azerbaijan|Georgia|Philippines|Malaysia|Brunei|Slovenia|Finland|Slovakia|Czechia|Eritrea|Japan|Paraguay|Yemen|Saudi Arabia|N. Cyprus|Cyprus|Morocco|Egypt|Libya|Ethiopia|Djibouti|Somaliland|Uganda|Rwanda|Bosnia and Herz.|Macedonia|Serbia|Montenegro|Kosovo|Trinidad and Tobago|S. Sudan".split('|')

let countries = null
const lookupTable = (countryNames) => {
  const map = new Map()
  for (const name of countryNames) map.set(fold(name), { name, country: name })
  for (const [alias, name] of Object.entries(COUNTRY_ALIASES)) map.set(fold(alias), { name, country: name })
  for (const s of INDIA) map.set(s, { name: 'India', country: 'India' })
  // US states win over a country of the same name (Georgia): he works in the US.
  for (const s of US_STATES) map.set(fold(s), { name: s, country: 'United States of America', state: s })
  return map
}

/**
 * Which US state or country a photo's place text points to, or null.
 * Looks at the region box first, then the place box, reading each from the
 * end ("Salem, Tamil Nadu, India" → India).
 */
export function resolveRegion(place, region) {
  const table = (countries ??= lookupTable(COUNTRIES))
  const parts = [region, place].flatMap((v) => String(v || '').split(/[,/;]|\s+-\s+/).reverse())
  let country = null
  for (const raw of parts) {
    const text = raw.trim()
    if (!text) continue
    let hit = table.get(fold(text)) ?? null
    // Two-letter US state codes: "CT", "Avon, CT".
    if (/^[A-Za-z]{2}$/.test(text) && ABBR.includes(text.toUpperCase())) {
      const s = US_STATES[ABBR.indexOf(text.toUpperCase())]
      hit = { name: s, country: 'United States of America', state: s }
    }
    if (hit?.state) return hit // a US state is the most useful answer ("Hartford, Connecticut, USA")
    country ??= hit
  }
  return country
}
