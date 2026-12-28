// The fixtures follow the official address registers (addresses.ts). Mechelen and Antwerp both
// have a Grote Markt. The house numbers and register replies are made up.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { asked, lookUp, type Address } from './addresses.ts';
import { KIT } from '../pages/search.ts';

const fl = (street: string, n: string | null, zip: string, town: string, lat = 51.0287, lon = 4.4814) => ({ Municipality: town, Zipcode: zip, Thoroughfarename: street, Housenumber: n, FormattedAddress: '', Location: { Lat_WGS84: lat, Lon_WGS84: lon } });
const bru = (street: string, n: string, zip: string, town: string, number = 'Found', name = 'Found') => ({ address: { street: { name: street, postCode: zip, municipality: town }, number: n }, score: 90, point: { x: 4.35246, y: 50.84675 }, qualificationText: { policeNumber: number, postCode: 'Found', municipality: 'Found', streetName: name } });
/** The registers, as each answers; what each was asked, and by whom. */
function registers(flanders: unknown, regional: unknown = { result: [] }) {
  const heard: { host: string; q: string; agent: string | null; other: string[] }[] = [];
  const send = (async (url: string | URL, init?: RequestInit) => {
    const u = new URL(String(url)), h = new Headers(init?.headers), own = u.host.includes('vlaanderen');
    heard.push({ host: u.host, q: u.searchParams.get(own ? 'q' : 'address')!, agent: h.get('user-agent'), other: [...h.keys()].filter((k) => k !== 'user-agent') });
    const a = own ? flanders : regional;
    if (a instanceof Error) throw a;
    return a instanceof Response ? a.clone() : new Response(JSON.stringify(a));
  }) as typeof fetch;
  return { send, heard };
}

const found = async (typed: string, flanders: unknown[], regional: unknown[] = []) => ((await lookUp(typed, registers({ LocationResult: flanders }, { result: regional }).send)) as { found: Address[] }).found.map((a) => `${a.street}, ${a.town}`);

test('what is an address: a street and a number, and nothing else that is typed there', () => {
  for (const yes of ['Grote Markt 9, 2800 Mechelen', 'Grote Markt 9', '2800 Mechelen, Grote Markt 9', 'Rue de la Reine 16', '16 rue de la Reine, Laeken', 'Mechelsesteenweg 1024', '1020 chaussée de Wemmel, Ganshoren', 'Chaussée de Wemmel 1015 Ganshoren', '1020 chaussée de Wemmel Ganshoren']) assert.ok(KIT.isAddress(yes), yes);
  for (const no of ['', 'Mechelen', '2800', '2800 Mechelen', '1850 Grimbergen', '2320 Hoogstraten', "3798 's-Gravenvoeren", 'Mechelen, Grote Markt', '51.0146, 4.4745', 'my mother', '12', `Grote Markt 9${' x'.repeat(80)}`]) assert.ok(!KIT.isAddress(no), no);
});

test('what is asked: the street, its number and the town, however they are typed, and nothing else that stands there', () => {
  const asks = (typed: string) => { const q = asked(typed); return q && [q.street, q.number, q.postcode ?? '', q.town].join('|'); };
  for (const [typed, want] of [
    ['  Grote Markt 9,  2800 Mechelen, Belgium ', 'Grote Markt|9|2800|Mechelen'],
    ['Grote Markt 9 Mechelen', 'Grote Markt|9||Mechelen'],
    ['Grote Markt 9 2800 Mechelen', 'Grote Markt|9|2800|Mechelen'],
    ['2800 Mechelen, Grote Markt 9', 'Grote Markt|9|2800|Mechelen'],
    ['Kerkstraat 5, 2811', 'Kerkstraat|5|2811|'],
    ['Rue de la Reine, 16, 1020 Laeken', 'Rue de la Reine|16|1020|Laeken'],
    ['16 Rue de la Reine, 1020 Laken', 'Rue de la Reine|16|1020|Laken'],
    ['1020 chaussée de Wemmel, Ganshoren', 'chaussée de Wemmel|1020||Ganshoren'],
    ['Chaussée de Wemmel 1015 Ganshoren', 'Chaussée de Wemmel|1015||Ganshoren'],
    ['Rue du 11 Novembre 5, Laeken', 'Rue du 11 Novembre|5||Laeken'],
    ['Modelstraat 22 a, Mechelen', 'Modelstraat|22a||Mechelen'],
    ['Kerkstraat 12 A Antwerpen', 'Kerkstraat|12A||Antwerpen'],
    // A box, a floor, whose it is: no register needs them.
    ...['9 bus 3', '9 bus3', '9 bte 2', '9/3', '9 app. 3', '9 b3', '9, 2de verdieping', '9-11'].map((n): [string, string] => [`Grote Markt ${n}, Mechelen`, 'Grote Markt|9||Mechelen']),
    ['Mum: Grote Markt 9, 2800 Mechelen', 'Grote Markt|9|2800|Mechelen'],
    ['Modeldreef 75, B-2801 Mechelen', 'Modeldreef|75|2801|Mechelen'],
    ['Oude Markt 13 - 2800 Mechelen', 'Oude Markt|13|2800|Mechelen'],
    ['Kladstraat 41 bus 2.01, Mechelen', 'Kladstraat|41||Mechelen'],
    ['Modellaan 20 0201, 2800 Mechelen', 'Modellaan|20|2800|Mechelen'],
    ['Modelsesteenweg 5A bus 0201 2801 Heffen', 'Modelsesteenweg|5A|2801|Heffen'],
    ['Rue Belliard 4 - 6, 1083 Ganshoren', 'Rue Belliard|4|1083|Ganshoren'],
    ['Kerkstraat 12 bus 3 A, Antwerpen', 'Kerkstraat|12||Antwerpen'], ['Kerkstraat 5bis, Antwerpen', 'Kerkstraat|5bis||Antwerpen'],
    ['Rue de la Reine n° 16, Laeken', 'Rue de la Reine|16||Laeken'], ['Kerkstraat nr. 5, Antwerpen', 'Kerkstraat|5||Antwerpen'],
    ["Kerkstraat 5, 3798 's-Gravenvoeren", "Kerkstraat|5|3798|'s-Gravenvoeren"], ["Kerkstraat 5 's-Gravenwezel", "Kerkstraat|5||'s-Gravenwezel"],
    ['Jan Peeters, Kerkstraat 5, 2800 Mechelen', 'Kerkstraat|5|2800|Mechelen'], ['Rue de la Reine - Koninginnestraat 16, 1020 Laken', 'Koninginnestraat|16|1020|Laken'],
    ['Place Ste-Catherine 5, Laeken', 'Place Sainte-Catherine|5||Laeken'], ['16, rue de la Reine, Laeken', 'rue de la Reine|16||Laeken'],
    // Numbers and signs that are a street's own.
    ['3 place du 4 Août, Halle', 'place du 4 Août|3||Halle'], ['Place du 4 Août, 3, Halle', 'Place du 4 Août|3||Halle'], ['2e Kerkstraat 5, Mechelen', '2e Kerkstraat|5||Mechelen'],
    ['Place du 4 Août 3, Halle', 'Place du 4 Août|3||Halle'], ['Koning Albert I-laan 5, Antwerpen', 'Koning Albert I-laan|5||Antwerpen'],
    ["'s-Hertogenstraat 5, 2801 Heffen", "'s-Hertogenstraat|5|2801|Heffen"], ['Steenweg op Mechelen 12, Mechelen', 'Steenweg op Mechelen|12||Mechelen'],
    ['St-Pietersplein 5 Antwerpen', 'Sint-Pietersplein|5||Antwerpen'], ['Rue St Jean 5, Laeken', 'Rue Saint-Jean|5||Laeken'],
    ['16 rue de la Reine bte 2, Laeken', 'rue de la Reine|16||Laeken'],
    // As it is written short.
    ['Av. Louise 54, Laeken', 'Avenue Louise|54||Laeken'], ['Modelstr. 12, Mechelen', 'Modelstraat|12||Mechelen'], ['Chée de Wemmel 10, Ganshoren', 'Chaussée de Wemmel|10||Ganshoren'],
  ] as [string, string][]) assert.equal(asks(typed), want, typed);
  for (const none of ['Grote Markt', '9', '']) assert.equal(asked(none), null, none);
});

test('the very number of the street typed, and only that', async () => {
  const r = registers({ LocationResult: [fl('Grote Markt', '1', '2000', 'Antwerpen', 51.221347, 4.399684), fl('Grote Markt', '10', '2000', 'Antwerpen'), fl('Grote Markt', '11', '2000', 'Antwerpen')] });
  assert.deepEqual(await lookUp('Grote Markt 1 bus 11, Antwerp', r.send), { found: [{ street: 'Grote Markt 1', town: '2000 Antwerpen', lat: 51.221, lon: 4.400 }] }, 'and where it is to some fifty metres: no km shown to a member leads to the door');
  assert.deepEqual(r.heard, [{ host: 'geo.api.vlaanderen.be', q: 'Grote Markt 1, Antwerpen', agent: 'open-house/0.1 (personal home search, low volume)', other: [] }], 'found by the first, the other hears nothing; and neither hears whose it is');
  // Its guesses are none: a number that isn't there, a box taken for one, a street nobody typed, or more or less of its name.
  assert.deepEqual(await found('Grote Markt 1019, 2000 Antwerpen', [fl('Grote Markt', '10', '2000', 'Antwerpen')]), []);
  assert.deepEqual(await found('Grote Markt 12/3, Antwerpen', [fl('Grote Markt', '3', '2000', 'Antwerpen')]), []);
  assert.deepEqual(await found('Rue du 11 Novembre 5, Halle', [fl('Rue du 11 Novembre', '11', '1500', 'Halle')]), []);
  assert.deepEqual(await found('UZ Mechelen 9', [fl('Monseigneur Modelplein', '9', '2800', 'Mechelen')]), []);
  assert.deepEqual(await found('Nieuwe Kerkstraat 12, Halle', [fl('Kerkstraat', '12', '1500', 'Halle')]), []);
  assert.deepEqual(await found('Kerkstraat 12, Halle', [fl('Kerkstraat Noord', '12', '1500', 'Halle')]), []);
  assert.deepEqual(await found('Kerkstraat 321, Halle', [fl('Kerkstraat', '32_1', '1500', 'Halle')]), []);
  assert.equal((await found('Avenue du Sacre-Coeur 5, Halle', [fl('Avenue du Sacré-Cœur', '5', '1500', 'Halle')])).length, 1);
  assert.deepEqual(await found('Modelstraat 5, Mechelen', [fl('Modelstraat', null, '2800', 'Mechelen')]), [], 'a street alone is no address');
  assert.deepEqual(await found('Kerkstraat 12-14, Halle', [fl('Kerkstraat', '12-14', '1500', 'Halle')]), ['Kerkstraat 12-14, 1500 Halle']);
});

test('in the town typed, and no other', async () => {
  // The number and street match, but the register answered for a different town.
  assert.deepEqual(await found('Rue de la Station 1, Wavre', [], [bru('Rue de la Station', '1', '1083', 'Ganshoren')]), []);
  assert.deepEqual(await found('Grote Markt 12, Mechelen', [fl('Grote Markt', '12', '2000', 'Antwerpen')]), []);
  assert.deepEqual(await found('Oude Markt 5 Mechelen', [fl('Oude Markt', '5', '3440', 'Zoutleeuw')]), []);
  // A village by its own name, a town by its French one.
  assert.deepEqual(await found('Kerkstraat 5, Hombeek', [fl('Kerkstraat', '5', '2811', 'Mechelen'), fl('Kerkstraat', '5', '2800', 'Mechelen')]), ['Kerkstraat 5, 2811 Mechelen']);
  assert.deepEqual(await found('Kerkstraat 5, Malines', [fl('Kerkstraat', '5', '2811', 'Mechelen')]), ['Kerkstraat 5, 2811 Mechelen']);

  // By its postcode where one has it; else by the town, whose main postcode is often written for all of it.
  const two = [fl('Kerkstraat', '12', '2018', 'Antwerpen'), fl('Kerkstraat', '12', '2000', 'Antwerpen')];
  assert.deepEqual(await found('Kerkstraat 12, 2000 Antwerpen', two), ['Kerkstraat 12, 2000 Antwerpen']);
  assert.deepEqual(await found('Kerkstraat 12, 2000 Antwerpen', two.slice(0, 1)), ['Kerkstraat 12, 2018 Antwerpen']);
  assert.deepEqual(await found('Kerkstraat 12, 2000', two.slice(0, 1)), []);
  // Two streets of one name in one town are both said; the same spot twice is one.
  assert.equal((await found('Kerkstraat 12, Antwerpen', [fl('Kerkstraat', '12', '2000', 'Antwerpen', 51.21), fl('Kerkstraat', '12', '2000', 'Antwerpen', 51.23), fl('Kerkstraat', '12', '2000', 'Antwerpen', 51.2301)])).length, 2);
});

test('a street that many towns have wants its town', async () => {
  const many = ['1501 Halle', '1601 Sint-Pieters-Leeuw', '1620 Drogenbos', '1640 Sint-Genesius-Rode', '1670 Pepingen'].map((t) => fl('Kerkstraat', '5', t.slice(0, 4), t.slice(5)));
  assert.deepEqual(await lookUp('Kerkstraat 5', registers({ LocationResult: many }).send), { many: true });
  assert.equal((await found('Kerkstraat 5', many.slice(0, 2))).length, 2);
});

test('city names in each register, including a commune addressed by the name of its region', async () => {
  for (const [typed, dutch, retry, french, matches] of [
    ['Antwerp', 'Antwerpen', '2000', 'Antwerp', false],
    ['Malines', 'Mechelen', null, 'Malines', false],
    ['Brussels', 'Brussel', null, 'Bruxelles', true],
  ] as const) {
    const r = registers({ LocationResult: [] }, { result: [bru('Avenue de l’Exposition', '16', '1083', 'Ganshoren')] });
    const result = await lookUp(`Avenue de l'Exposition 16, ${typed}`, r.send);
    assert.deepEqual(result, { found: matches ? [{ street: 'Avenue de l’Exposition 16', town: '1083 Ganshoren', lat: 50.847, lon: 4.352 }] : [] });
    assert.deepEqual(r.heard.map((h) => [h.host, h.q]), [
      ['geo.api.vlaanderen.be', `Avenue de l'Exposition 16, ${dutch}`],
      ...(retry ? [['geo.api.vlaanderen.be', `Avenue de l'Exposition 16, ${retry}`]] : []),
      ['geoservices.irisnet.be', `Avenue de l'Exposition 16, ${french}`],
    ]);
  }
});

test('the regional register is asked in French after the Flemish one, and its guesses are rejected', async () => {
  const none = { LocationResult: [] }, station = { result: [bru('Rue de la Station', '16', '1083', 'Ganshoren')] };
  const r = registers(none, station);
  assert.deepEqual(await lookUp('Rue de la Station 16, Ganshoren', r.send), { found: [{ street: 'Rue de la Station 16', town: '1083 Ganshoren', lat: 50.847, lon: 4.352 }] });
  assert.deepEqual(r.heard.map((h) => [h.host, h.q]), [
    ['geo.api.vlaanderen.be', 'Rue de la Station 16, Ganshoren'],
    ['geo.api.vlaanderen.be', 'Rue de la Station 16, 1083'],
    ['geoservices.irisnet.be', 'Rue de la Station 16, Ganshoren'],
  ]);
  assert.deepEqual(await found('Rue de la Station 9999, Ganshoren', [], [bru('Rue de la Station', '9999', '1083', 'Ganshoren', 'Position interpolate')]), []);
  assert.deepEqual(await found('Rue de la Station 16, Ganshoren', [], [{ qualificationText: { policeNumber: 'Found' } }, ...station.result]), ['Rue de la Station 16, 1083 Ganshoren'], 'a row with nothing in it is passed over');
  assert.equal((await found("avenue de l'eglise 100, ganshoren", [], [bru('Avenue de l’Église', '100', '1083', 'Ganshoren', 'Found', 'Not found or does not match perfectly')])).length, 1, 'typed without its accents');
});

test('only the Flemish register hears a Flemish postcode, and neither hears a Walloon one', async () => {
  const r = registers({ LocationResult: [] });
  await lookUp('Modelstraat 12, 2800 Mechelen', r.send);
  assert.deepEqual(r.heard.map((h) => h.q), ['Modelstraat 12, 2800', 'Modelstraat 12, Mechelen'], 'by the postcode, then the town: a main postcode is often written for all of it');
  assert.ok(r.heard.every((h) => h.host === 'geo.api.vlaanderen.be'));
  const v = registers({ LocationResult: [] });
  await lookUp('Kerkstraat 5, Hombeek', v.send);
  assert.deepEqual(v.heard.map((h) => h.q).slice(0, 2), ['Kerkstraat 5, Hombeek', 'Kerkstraat 5, 2811'], 'a village by its name, then by its postcode');
  const w = registers({ LocationResult: [] });
  for (const no of ['Rue de la Station 5, 1300 Wavre', 'Grote Markt']) assert.deepEqual(await lookUp(no, w.send), { found: [] });
  assert.deepEqual(w.heard, []);
});

test('a register that does not answer is not one that has nothing, and the address is in no log', async (t) => {
  const lines: string[] = [];
  t.mock.method(console, 'error', (...a: unknown[]) => { lines.push(a.map(String).join(' ')); });
  const down = new TypeError('fetch failed: https://geo.api.vlaanderen.be/geolocation/v4/Location?q=Grote%20Markt%209');
  assert.deepEqual(await lookUp('Grote Markt 9, Mechelen', registers(down).send), { lost: true });
  assert.deepEqual(await lookUp('Grote Markt 9, Mechelen', registers(new Response('busy', { status: 503 })).send), { lost: true });
  assert.deepEqual(await lookUp('Grote Markt 9, Mechelen', registers({ LocationResult: 'x' }).send), { lost: true }, 'nor one whose answer cannot be read');
  assert.equal(((await lookUp('Rue de la Station 16, Ganshoren', registers(down, { result: [bru('Rue de la Station', '16', '1083', 'Ganshoren')] }).send)) as { found: unknown[] }).found.length, 1, 'what the other has, it has');
  assert.ok(lines.length >= 4);
  for (const l of lines) assert.doesNotMatch(l, /Markt|Station|q=/);
});
