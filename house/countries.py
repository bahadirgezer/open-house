"""Every country by its two letters and by its names in English, Dutch, French and German, with a few more names for those that have notes on buying or renting.

The server (mcp/src/open_house/countries.py) and `open-house rank` (house/countries.py) each have this file, because each has to work without the other. A test holds them the same, byte for byte.
From tzdata's iso3166.tab and Intl.DisplayNames (ICU 79.1). Distinct spellings only."""

from __future__ import annotations

import unicodedata

REGIONS = """\
AD|Andorra|Andorre
AE|United Arab Emirates|Verenigde Arabische Emiraten|Émirats arabes unis|Vereinigte Arabische Emirate
AF|Afghanistan
AG|Antigua & Barbuda|Antigua en Barbuda|Antigua-et-Barbuda|Antigua und Barbuda
AI|Anguilla
AL|Albania|Albanië|Albanie|Albanien
AM|Armenia|Armenië|Arménie|Armenien
AO|Angola
AQ|Antarctica|Antarctique|Antarktis
AR|Argentina|Argentinië|Argentine|Argentinien
AS|American Samoa|Amerikaans-Samoa|Samoa américaines|Amerikanisch-Samoa|Samoa (American)
AT|Austria|Oostenrijk|Autriche|Österreich
AU|Australia|Australië|Australie|Australien
AW|Aruba
AX|Åland Islands|Åland|Îles Åland|Ålandinseln
AZ|Azerbaijan|Azerbeidzjan|Azerbaïdjan|Aserbaidschan
BA|Bosnia & Herzegovina|Bosnië en Herzegovina|Bosnie-Herzégovine|Bosnien und Herzegowina
BB|Barbados|Barbade
BD|Bangladesh|Bangladesch
BE|Belgium|België|Belgique|Belgien
BF|Burkina Faso
BG|Bulgaria|Bulgarije|Bulgarie|Bulgarien
BH|Bahrain|Bahrein|Bahreïn
BI|Burundi
BJ|Benin|Bénin
BL|St. Barthélemy|Saint-Barthélemy|St Barthelemy
BM|Bermuda|Bermudes
BN|Brunei|Brunei Darussalam
BO|Bolivia|Bolivie|Bolivien
BQ|Caribbean Netherlands|Caribisch Nederland|Pays-Bas caribéens|Karibische Niederlande|Caribbean NL
BR|Brazil|Brazilië|Brésil|Brasilien
BS|Bahamas|Bahama’s
BT|Bhutan|Bhoutan
BV|Bouvet Island|Bouveteiland|Île Bouvet|Bouvetinsel
BW|Botswana|Botsuana
BY|Belarus|Biélorussie
BZ|Belize
CA|Canada|Kanada
CC|Cocos (Keeling) Islands|Cocoseilanden|Îles Cocos|Kokosinseln
CD|Congo - Kinshasa|Congo-Kinshasa|Kongo-Kinshasa|Congo (Dem. Rep.)
CF|Central African Republic|Centraal-Afrikaanse Republiek|République centrafricaine|Zentralafrikanische Republik|Central African Rep.
CG|Congo - Brazzaville|Congo-Brazzaville|Kongo-Brazzaville|Congo (Rep.)
CH|Switzerland|Zwitserland|Suisse|Schweiz
CI|Côte d’Ivoire|Ivoorkust
CK|Cook Islands|Cookeilanden|Îles Cook|Cookinseln
CL|Chile|Chili
CM|Cameroon|Kameroen|Cameroun|Kamerun
CN|China|Chine
CO|Colombia|Colombie|Kolumbien
CR|Costa Rica
CU|Cuba|Kuba
CV|Cape Verde|Kaapverdië|Cap-Vert|Cabo Verde
CW|Curaçao
CX|Christmas Island|Christmaseiland|Île Christmas|Weihnachtsinsel
CY|Cyprus|Chypre|Zypern
CZ|Czechia|Tsjechië|Tchéquie|Tschechien|Czech Republic
DE|Germany|Duitsland|Allemagne|Deutschland
DJ|Djibouti|Dschibuti
DK|Denmark|Denemarken|Danemark|Dänemark
DM|Dominica|Dominique
DO|Dominican Republic|Dominicaanse Republiek|République dominicaine|Dominikanische Republik
DZ|Algeria|Algerije|Algérie|Algerien
EC|Ecuador|Équateur
EE|Estonia|Estland|Estonie
EG|Egypt|Egypte|Égypte|Ägypten
EH|Western Sahara|Westelijke Sahara|Sahara occidental|Westsahara
ER|Eritrea|Érythrée
ES|Spain|Spanje|Espagne|Spanien
ET|Ethiopia|Ethiopië|Éthiopie|Äthiopien
FI|Finland|Finlande|Finnland
FJ|Fiji|Fidji|Fidschi
FK|Falkland Islands|Falklandeilanden|Îles Malouines|Falklandinseln
FM|Micronesia|Micronésie|Mikronesien
FO|Faroe Islands|Faeröer|Îles Féroé|Färöer
FR|France|Frankrijk|Frankreich
GA|Gabon|Gabun
GB|United Kingdom|Verenigd Koninkrijk|Royaume-Uni|Vereinigtes Königreich|Britain (UK)
GD|Grenada|Grenade
GE|Georgia|Georgië|Géorgie|Georgien
GF|French Guiana|Frans-Guyana|Guyane française|Französisch-Guayana
GG|Guernsey|Guernesey
GH|Ghana
GI|Gibraltar
GL|Greenland|Groenland|Grönland
GM|Gambia|Gambie
GN|Guinea|Guinee|Guinée
GP|Guadeloupe
GQ|Equatorial Guinea|Equatoriaal-Guinea|Guinée équatoriale|Äquatorialguinea
GR|Greece|Griekenland|Grèce|Griechenland
GS|South Georgia & South Sandwich Islands|Zuid-Georgia en Zuidelijke Sandwicheilanden|Géorgie du Sud-et-les Îles Sandwich du Sud|Südgeorgien und die Südlichen Sandwichinseln|South Georgia & the South Sandwich Islands
GT|Guatemala
GU|Guam
GW|Guinea-Bissau|Guinee-Bissau|Guinée-Bissau
GY|Guyana
HK|Hong Kong SAR China|Hongkong SAR van China|R.A.S. chinoise de Hong Kong|Sonderverwaltungsregion Hongkong|Hong Kong
HM|Heard Island & McDonald Islands|Heard en McDonaldeilanden|Îles Heard-et-MacDonald|Heard und McDonaldinseln
HN|Honduras
HR|Croatia|Kroatië|Croatie|Kroatien
HT|Haiti|Haïti
HU|Hungary|Hongarije|Hongrie|Ungarn
ID|Indonesia|Indonesië|Indonésie|Indonesien
IE|Ireland|Ierland|Irlande|Irland
IL|Israel|Israël
IM|Isle of Man|Île de Man
IN|India|Inde|Indien
IO|British Indian Ocean Territory|Brits Indische Oceaanterritorium|Territoire britannique de l’océan Indien|Britisches Territorium im Indischen Ozean
IQ|Iraq|Irak
IR|Iran
IS|Iceland|IJsland|Islande|Island
IT|Italy|Italië|Italie|Italien
JE|Jersey
JM|Jamaica|Jamaïque|Jamaika
JO|Jordan|Jordanië|Jordanie|Jordanien
JP|Japan|Japon
KE|Kenya|Kenia
KG|Kyrgyzstan|Kirgizië|Kirghizstan|Kirgisistan
KH|Cambodia|Cambodja|Cambodge|Kambodscha
KI|Kiribati
KM|Comoros|Comoren|Comores|Komoren
KN|St. Kitts & Nevis|Saint Kitts en Nevis|Saint-Christophe-et-Niévès|St. Kitts und Nevis|St Kitts & Nevis
KP|North Korea|Noord-Korea|Corée du Nord|Nordkorea|Korea (North)
KR|South Korea|Zuid-Korea|Corée du Sud|Südkorea|Korea (South)
KW|Kuwait|Koeweit|Koweït
KY|Cayman Islands|Kaaimaneilanden|Îles Caïmans|Kaimaninseln
KZ|Kazakhstan|Kazachstan|Kasachstan
LA|Laos
LB|Lebanon|Libanon|Liban
LC|St. Lucia|Saint Lucia|Sainte-Lucie|St Lucia
LI|Liechtenstein
LK|Sri Lanka
LR|Liberia
LS|Lesotho
LT|Lithuania|Litouwen|Lituanie|Litauen
LU|Luxembourg|Luxemburg
LV|Latvia|Letland|Lettonie|Lettland
LY|Libya|Libië|Libye|Libyen
MA|Morocco|Marokko|Maroc
MC|Monaco
MD|Moldova|Moldavië|Moldavie|Republik Moldau
ME|Montenegro|Monténégro
MF|St. Martin|Saint-Martin|St Martin (French)
MG|Madagascar|Madagaskar
MH|Marshall Islands|Marshalleilanden|Îles Marshall|Marshallinseln
MK|North Macedonia|Noord-Macedonië|Macédoine du Nord|Nordmazedonien
ML|Mali
MM|Myanmar (Burma)|Myanmar (Birma)|Myanmar (Birmanie)|Myanmar
MN|Mongolia|Mongolië|Mongolie|Mongolei
MO|Macao SAR China|Macau SAR van China|R.A.S. chinoise de Macao|Sonderverwaltungsregion Macau|Macau
MP|Northern Mariana Islands|Noordelijke Marianen|Îles Mariannes du Nord|Nördliche Marianen
MQ|Martinique
MR|Mauritania|Mauritanië|Mauritanie|Mauretanien
MS|Montserrat
MT|Malta|Malte
MU|Mauritius|Maurice
MV|Maldives|Maldiven|Malediven
MW|Malawi
MX|Mexico|Mexique|Mexiko
MY|Malaysia|Maleisië|Malaisie
MZ|Mozambique|Mosambik
NA|Namibia|Namibië|Namibie
NC|New Caledonia|Nieuw-Caledonië|Nouvelle-Calédonie|Neukaledonien
NE|Niger
NF|Norfolk Island|Norfolk|Île Norfolk|Norfolkinsel
NG|Nigeria
NI|Nicaragua
NL|Netherlands|Nederland|Pays-Bas|Niederlande
NO|Norway|Noorwegen|Norvège|Norwegen
NP|Nepal|Népal
NR|Nauru
NU|Niue
NZ|New Zealand|Nieuw-Zeeland|Nouvelle-Zélande|Neuseeland
OM|Oman
PA|Panama
PE|Peru|Pérou
PF|French Polynesia|Frans-Polynesië|Polynésie française|Französisch-Polynesien
PG|Papua New Guinea|Papoea-Nieuw-Guinea|Papouasie-Nouvelle-Guinée|Papua-Neuguinea
PH|Philippines|Filipijnen|Philippinen
PK|Pakistan
PL|Poland|Polen|Pologne
PM|St. Pierre & Miquelon|Saint-Pierre en Miquelon|Saint-Pierre-et-Miquelon|St. Pierre und Miquelon|St Pierre & Miquelon
PN|Pitcairn Islands|Pitcairneilanden|Îles Pitcairn|Pitcairninseln|Pitcairn
PR|Puerto Rico|Porto Rico
PS|Palestinian Territories|Palestijnse gebieden|Territoires palestiniens|Palästinensische Autonomiegebiete|Palestine
PT|Portugal
PW|Palau|Palaos
PY|Paraguay
QA|Qatar|Katar
RE|Réunion|La Réunion
RO|Romania|Roemenië|Roumanie|Rumänien
RS|Serbia|Servië|Serbie|Serbien
RU|Russia|Rusland|Russie|Russland
RW|Rwanda|Ruanda
SA|Saudi Arabia|Saoedi-Arabië|Arabie saoudite|Saudi-Arabien
SB|Solomon Islands|Salomonseilanden|Îles Salomon|Salomonen
SC|Seychelles|Seychellen
SD|Sudan|Soedan|Soudan
SE|Sweden|Zweden|Suède|Schweden
SG|Singapore|Singapour|Singapur
SH|St. Helena, Ascension & Tristan da Cunha|Sint-Helena|Sainte-Hélène|St. Helena|St Helena
SI|Slovenia|Slovenië|Slovénie|Slowenien
SJ|Svalbard & Jan Mayen|Spitsbergen en Jan Mayen|Svalbard et Jan Mayen|Spitzbergen und Jan Mayen
SK|Slovakia|Slowakije|Slovaquie|Slowakei
SL|Sierra Leone
SM|San Marino|Saint-Marin
SN|Senegal|Sénégal
SO|Somalia|Somalië|Somalie
SR|Suriname
SS|South Sudan|Zuid-Soedan|Soudan du Sud|Südsudan
ST|São Tomé & Príncipe|Sao Tomé en Principe|Sao Tomé-et-Principe|São Tomé und Príncipe|Sao Tome & Principe
SV|El Salvador|Salvador
SX|Sint Maarten|Sint-Maarten|Saint-Martin (partie néerlandaise)|St Maarten (Dutch)
SY|Syria|Syrië|Syrie|Syrien
SZ|Eswatini|Eswatini (Swaziland)
TC|Turks & Caicos Islands|Turks- en Caicoseilanden|Îles Turques-et-Caïques|Turks- und Caicosinseln|Turks & Caicos Is
TD|Chad|Tsjaad|Tchad|Tschad
TF|French Southern and Antarctic Lands|Franse Gebieden in de zuidelijke Indische Oceaan|Terres australes françaises|Französische Süd- und Antarktisgebiete|French S. Terr.
TG|Togo
TH|Thailand|Thaïlande
TJ|Tajikistan|Tadzjikistan|Tadjikistan|Tadschikistan
TK|Tokelau
TL|Timor-Leste|Oost-Timor|Timor oriental|East Timor
TM|Turkmenistan|Turkménistan
TN|Tunisia|Tunesië|Tunisie|Tunesien
TO|Tonga
TR|Türkiye|Turkije|Turquie|Türkei|Turkey
TT|Trinidad & Tobago|Trinidad en Tobago|Trinité-et-Tobago|Trinidad und Tobago
TV|Tuvalu
TW|Taiwan|Taïwan
TZ|Tanzania|Tanzanie|Tansania
UA|Ukraine|Oekraïne
UG|Uganda|Oeganda|Ouganda
UM|U.S. Outlying Islands|Kleine afgelegen eilanden van de Verenigde Staten|Îles mineures éloignées des États-Unis|Amerikanische Überseeinseln|US minor outlying islands
US|United States|Verenigde Staten|États-Unis|Vereinigte Staaten
UY|Uruguay
UZ|Uzbekistan|Oezbekistan|Ouzbékistan|Usbekistan
VA|Vatican City|Vaticaanstad|État de la Cité du Vatican|Vatikanstadt
VC|St. Vincent & Grenadines|Saint Vincent en de Grenadines|Saint-Vincent-et-les Grenadines|St. Vincent und die Grenadinen|St Vincent
VE|Venezuela
VG|British Virgin Islands|Britse Maagdeneilanden|Îles Vierges britanniques|Britische Jungferninseln|Virgin Islands (UK)
VI|U.S. Virgin Islands|Amerikaanse Maagdeneilanden|Îles Vierges des États-Unis|Amerikanische Jungferninseln|Virgin Islands (US)
VN|Vietnam|Viêt Nam
VU|Vanuatu
WF|Wallis & Futuna|Wallis en Futuna|Wallis-et-Futuna|Wallis und Futuna
WS|Samoa|Samoa (western)
YE|Yemen|Jemen|Yémen
YT|Mayotte
ZA|South Africa|Zuid-Afrika|Afrique du Sud|Südafrika
ZM|Zambia|Zambie|Sambia
ZW|Zimbabwe|Simbabwe
"""


def spelling(name: str) -> str:
    """A name without its capitals, accents, full stops, hyphens and "the"."""
    plain = "".join(c for c in unicodedata.normalize("NFD", name.casefold()) if not unicodedata.combining(c))
    return " ".join(plain.replace("ı", "i").replace("’", "'").replace(".", "").replace("-", " ").split()).removeprefix("the ")


NAMES = {row[:2]: row.split("|")[1] for row in REGIONS.splitlines()}
CODES = {spelling(name): row[:2] for row in REGIONS.splitlines() for name in row.split("|")} | {
    name: code for code, names in {        # what else people call the countries that have notes
        "BE": "bel|belgio|belgica|belcika", "NL": "nld|holland|holanda|olanda|hollande|hollanda|paises bajos|paises baixos|paesi bassi",
        "DE": "deu|alemania|germania|alemanha|almanya", "FR": "fra|francia|franca|fransa", "US": "usa|united states of america|estados unidos|stati uniti|amerika birlesik devletleri",
        "GB": "uk|gbr|great britain|britain|england|scotland|wales|northern ireland|reino unido|regno unito|birlesik krallik"}.items() for name in names.split("|")}


def country(value: object) -> str:
    """The two letters of the country that this is a name of, or "" for everything else."""
    return CODES.get(spelling(value), "") if isinstance(value, str) and len(value) <= 60 and value.isprintable() else ""
