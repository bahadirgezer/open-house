// What an ad's words say of six things a form may say otherwise, in the three languages of the ads.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { wordsOf } from './ad-words.ts';

const parking = (t: string) => { const p = wordsOf(t).parking; return p && [p.how, p.price]; };

test('a parking place that must be bought, that can be, that is in the price, and that is not there', () => {
  assert.deepEqual(parking('De garagebox naast de inkom (€ 27.000) dient verplicht mee gekocht te worden.'), ['must', 27000]);
  assert.deepEqual(parking('Een staanplaats dient samen gekocht te worden aan 31.000 euro.'), ['must', 31000]);
  assert.deepEqual(parking('Garage (obligatoire) : 25.000 €.'), ['must', 25000]);
  assert.deepEqual(parking('Een pluspunt is dat er ook een staanplaats bij gekocht kan worden.'), ['can', null]);
  assert.deepEqual(parking('Wie wil, heeft de mogelijkheid om achteraan een garagebox te kopen (€ 27.000).'), ['can', 27000]);
  assert.deepEqual(parking('Une place au parking du dessous : elle peut être acquise séparément et sans obligation, au prix de 24.000 €.'), ['can', 24000]);
  assert.deepEqual(parking('Parking spaces are sold optionally, one for each flat, below the building.'), ['can', null]);
  assert.deepEqual(parking('Garagebox nr. 4 komt mee, inbegrepen in het bedrag.'), ['in', null]);
  assert.deepEqual(parking('Prix affiché : emplacement de parking compris, au niveau -1.'), ['in', null]);
  assert.deepEqual(parking('Het gebouw heeft geen garage en geen oprit; parkeren doet u gratis op straat.'), ['none', null]);
  assert.equal(parking('Tweede verdieping, dicht bij de trein. Uw wagen parkeren kan gratis langs de stoep.'), null);
  assert.equal(parking('Appartement met garage, te koop.'), null, 'it names one, and does not say how it is sold');
});

test('the strongest word an ad has of its parking stands, with the sentence that says it', () => {
  const p = wordsOf('Kelderberging en fietsenstalling inbegrepen. Ook de eerste garage is inbegrepen in het bedrag. Tweede garagebox verplicht samen aan te kopen (€ 15.000).').parking!;
  assert.equal(p.how, 'must');
  assert.match(p.quote, /Tweede garagebox verplicht/);
});

test('an energy use counts only when it is a square metre’s', () => {
  const of = (t: string) => wordsOf(t).kwh.map((k) => k.n);
  assert.deepEqual(of('EPC: 447 kWh/m² elk jaar.'), [447]);
  assert.deepEqual(of('Energy score: C- (157 kWh/m²/year – 34 kg CO₂/m²/year).'), [157]);
  assert.deepEqual(of('PEB D (214 kWh/m².an) - EPC 187,5 kWh/m2'), [214, 187.5]);
  assert.deepEqual(of('EPC van 212 kWh/(m² jaar)'), [212]);
  assert.deepEqual(of('De zonnepanelen leveren 3.100 kWh. Consommation totale : 9.150 kWh/an.'), []);
});

test('bedrooms: the numbers an ad gives, and not those it dreams of', () => {
  const of = (t: string) => wordsOf(t).bedrooms.map((b) => b.n);
  assert.deepEqual(of('Woonkamer, daarachter twee slaapkamers van 14 en 11 m², dan de badkamer.'), [2]);
  assert.deepEqual(of('Quiet 2-bedroom flat, its two airy bedrooms on the yard.'), [2]);
  assert.deepEqual(of('Au premier étage, 84 m² avec deux grandes chambres et une terrasse.'), [2]);
  assert.deepEqual(of('Eén ruime slaapkamer.'), [1]);
  assert.deepEqual(of('This floor was two bedrooms originally, and a wall would make it so once more.'), []);
  assert.deepEqual(of('With the attic it could grow into a duplex with three bedrooms, 108 m² in all.'), []);
  assert.deepEqual(of('There is an attic to convert, with room for 2 additional bedrooms.'), []);
  assert.deepEqual(of('Bovenverdieping, 2 à 3 slaapkamers.'), [], 'a range is no number');
  assert.deepEqual(of('Studio’s, tot appartementen toe met drie slaapkamers.'), [], 'a project’s other homes');
});

test('a tenant, until when, and a home that is free', () => {
  const of = (t: string) => { const w = wordsOf(t).tenant; return w && [w.how, w.until]; };
  assert.deepEqual(of('Het pand is verhuurd. Volgens het huurcontract blijft de huurder tot 30 september 2028.'), ['let', '30 september 2028']);
  assert.deepEqual(of('Op dit moment verhuurd.'), ['let', null]);
  assert.deepEqual(of('Verhuurd tot 30/04/2029, huur € 1.040 per maand.'), ['let', '30/04/2029']);
  assert.deepEqual(of('This studio is leased to a student until summer.'), ['let', null]);
  assert.deepEqual(of('Loué à ce jour, bail jusqu’au 28 février 2027.'), ['let', '28 février 2027']);
  assert.deepEqual(of('Vrij bij akte.'), ['free', null]);
  assert.deepEqual(of('Libre à l’acte.'), ['free', null]);
  assert.equal(of('Voor wie belegt: kan verhuurd worden tegen € 890.'), null);
  assert.equal(of('Gemakkelijk te verhuren.'), null);
});

test('sun that is promised, outside and inside', () => {
  const of = (t: string) => wordsOf(t).sunny.map((s) => s.where);
  assert.deepEqual(of('Lichtrijke leefruimte, zonnig terras.'), ['outside', 'inside']);
  assert.deepEqual(of('A bright living room, then a sunny terrace.'), ['outside', 'inside']);
  assert.deepEqual(of('Salon lumineux ouvrant vers la terrasse ensoleillée.'), ['outside', 'inside']);
  assert.deepEqual(of('Appartement in een stille straat, met terras. Zonnepanelen. Zonnewering.'), []);
});

test('photos that are of another home', () => {
  assert.match(wordsOf('Vrij bij akte. Voor het interieur tonen wij foto’s uit een gelijkaardig appartement, twee verdiepingen hoger.').elsewhere!, /gelijkaardig/);
  assert.match(wordsOf("Weet wel: wat deze foto's laten zien, is een identiek appartement op een ander verdiep.").elsewhere!, /identiek/);
  assert.equal(wordsOf('Alle foto’s staan online. Hiernaast verkopen wij een identiek appartement.').elsewhere, null);
});

test('no words, no answers', () => {
  assert.deepEqual(wordsOf(null), { kwh: [], bedrooms: [], parking: null, tenant: null, sunny: [], elsewhere: null });
});

// Each of these was once read wrongly.
test('what is easily read wrongly', () => {
  assert.equal(parking('Zonder renovatieverplichting, want label C, en met garage, tuin en terras.'), null, 'an obligation to renovate is none to buy');
  assert.equal(parking('Dankzij de staanplaats beneden hebt u geen parking problemen meer.'), null);
  assert.equal(parking('Included are two bicycle parking spaces behind the house.'), null);
  assert.equal(parking('Fietsenstalling inbegrepen.'), null);
  assert.deepEqual(parking('There is a terrace, a hall, and for 26.000 euros a parking space where an electric car can charge.'), ['can', 26000]);
  assert.deepEqual(parking('Garage op niveau -1 komt erbij, + €34.000 (verplicht).'), ['must', 34000]);
  assert.deepEqual(wordsOf('Label G met een primair verbruik: 1043 kWh/m² elk jaar.').kwh.map((k) => k.n), [1043]);
  assert.deepEqual(wordsOf('Eén kamer met een bureau ernaast (of 2 slaapkamers).').bedrooms, []);
  assert.deepEqual(wordsOf('The seven units are studios, one and two bedroom flats.').bedrooms, []);
  assert.deepEqual(wordsOf('Every floor has one studio next to 2- and 3-bedroom flats.').bedrooms, []);
  assert.deepEqual(wordsOf('Triplex, 4/5-bedroom, on a corner.').bedrooms, []);
  assert.deepEqual(parking('Garage inbegrepen. Er is nog een tweede garagebox te koop voor € 24.000.'), ['in', null], 'the second place is not the one its box counts');
  assert.equal(wordsOf('It is rented for some months still, yet vacant at the deed.').tenant!.how, 'free');
  assert.equal(wordsOf('Tien jaar lang is deze woning verhuurd geweest.').tenant, null);
  assert.equal(wordsOf('The flat is rented at €1,035 a month, the nine-year lease expiring on 28/02/2029.').tenant!.until, '28/02/2029');
});

test('a text made to be slow is not', () => {
  const began = performance.now();
  for (const bit of ['garage dient ', 'parking moet ', '28.000 ', 'zonnige mooie ', 'foto ', 'twee grote ']) wordsOf(bit.repeat(20_000));
  assert.ok(performance.now() - began < 1500);
});

test('a duty is to buy the place, not another duty in the same sentence', () => {
  const how = (t: string) => wordsOf(t).parking?.how ?? null;
  for (const t of ['Huis met garage, EPC verplicht.', 'Met garage, en bij verkoop is een asbestattest verplicht.', 'Verplicht te renoveren huis met twee garages.', 'Geen verplichte afname van de garage.', 'Verplicht te renoveren huis, garage ernaast, werken geraamd op € 45.000.', 'Garage en EPC verplicht.', 'Achat du garage non-obligatoire.']) assert.notEqual(how(t), 'must', t);
  for (const t of ['Verplichte aankoop van de garagebox beneden: € 26.000.', 'De garagebox (€ 27.000) dient door de koper van de flat verplicht gekocht te worden.', 'Staanplaats verplicht bij te kopen.', 'Garage verplicht, € 20.000.', 'Achat du garage obligatoire.', 'Parking obligatoire, en sus : € 21.000.', 'The purchase of one parking space is mandatory.', 'Parking space indoors, €32,000 extra and mandatory.', 'Garage box (K12) MANDATORY (+ €29,000).', 'Parking (mandatory, on top of the price) and a bike shed.', 'Parking & cellar mandatory.', 'Garagebox beneden (verplichte meerprijs: +38.000 €).', 'The garage below must be bought with it.']) assert.equal(how(t), 'must', t);
});

test('possible is the place, not whatever else is possible in the same sentence', () => {
  const how = (t: string) => wordsOf(t).parking?.how ?? null;
  for (const t of ['Huis met garage en een zolder met mogelijkheid tot een slaapkamer.', 'Garage, met mogelijkheid tot een laadpaal.', 'Winkels en een openbare parking op de hoek, mogelijkheid tot uitbreiden.', 'Maison, garage et possibilité de faire une chambre de plus.']) assert.equal(how(t), null, t);
  for (const t of ['Mogelijkheid tot aankoop: garagebox nr. 12.', 'Mogelijkheid om een staanplaats te verkrijgen.', 'Mogelijkheid tot bijkomende garage.', 'Garagebox mogelijk.', 'Autostaanplaats ernaast, te koop voor € 16.000.', "Possibilité d'acquérir aussi un parking.", 'Possibilité de parking.', 'Mogelijkheid tot huur van de garage.']) assert.equal(how(t), 'can', t);
});

test('what a renovation asks for is not what the home uses', () => {
  const kwh = (t: string) => wordsOf(t).kwh.map((k) => k.n);
  assert.deepEqual(kwh('Renovatieverplichting: u hebt 6 jaar om EPC-label D te halen (400 kWh/m²).'), []);
  assert.deepEqual(kwh('Na de werken verbruikt het 95 kWh/m².'), []);
  assert.deepEqual(kwh('Drie jaar terug gerenoveerd, nu EPC 142 kWh/m².'), [142]);
});

test('no lease, and a lease of something else', () => {
  const how = (t: string) => wordsOf(t).tenant?.how ?? null;
  for (const t of ['Er is geen huurcontract.', 'Voor de zonnepanelen loopt een huurcontract.', 'Huurovereenkomst mogelijk.', 'Sans bail en cours.']) assert.equal(how(t), null, t);
  for (const t of ['Libre de tout bail en cours.', 'Vrij van huurovereenkomst.', 'Vrij bij akte.']) assert.equal(how(t), 'free', t);
  assert.equal(how('Een huurcontract bindt de koper tot 30 september 2028.'), 'let');
});

test('the bedrooms of other flats in the building', () => {
  for (const t of ['Residentie: 1, 2 of 3 slaapkamers, per appartement anders.', 'Beschikbaar: ook appartementen met 3 slaapkamers.', 'Ook nog beschikbaar: duplex met 3 slaapkamers.']) assert.deepEqual(wordsOf(t).bedrooms, [], t);
  assert.deepEqual(wordsOf('Appartement bovenaan, met 2 slaapkamers, bad en terras.').bedrooms.map((b) => b.n), [2]);
});

test('little light is not praise of it', () => {
  for (const t of ['Weinig lichtinval.', 'Peu lumineux.', 'Natural light is limited.', 'Geen zonnig terras.', 'Pas très lumineux.']) assert.deepEqual(wordsOf(t).sunny, [], t);
  assert.deepEqual(wordsOf('Geen buren aan de overkant, een zonnig terras, veel lichtinval.').sunny.map((q) => q.where), ['outside', 'inside']);
});
