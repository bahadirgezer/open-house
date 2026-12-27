// The cities a home is placed by, and the public locations a place of a hunt can have. By name, so none comes before another: a list or a filter
// shows them in this order. For another country, or for a part of this one, this is the file to write anew.

/** The cities a home is placed by, each with its centre and its main station. Public coordinates, rounded to about ten metres (the squares
 *  OpenStreetMap's, the stations iRail's). A home is measured against the nearest. */
export interface City { name: string; centre: string; station: string; centreAt: [number, number]; stationAt: [number, number] }
export const CITIES: City[] = [
  { name: 'Antwerp', centre: 'the Grote Markt', station: 'Antwerp-Central', centreAt: [51.2213, 4.3997], stationAt: [51.2172, 4.4211] },
  { name: 'Bruges', centre: 'the Markt', station: 'Bruges station', centreAt: [51.2085, 3.2247], stationAt: [51.1972, 3.2167] },
  { name: 'Brussels', centre: 'the Grand-Place', station: 'Brussels-Central', centreAt: [50.8467, 4.3525], stationAt: [50.8455, 4.3571] },
  { name: 'Ghent', centre: 'the Korenmarkt', station: 'Ghent-Sint-Pieters', centreAt: [51.0545, 3.7219], stationAt: [51.0359, 3.7107] },
  { name: 'Hasselt', centre: 'the Grote Markt', station: 'Hasselt station', centreAt: [50.9295, 5.3376], stationAt: [50.9308, 5.3276] },
  { name: 'Kortrijk', centre: 'the Grote Markt', station: 'Kortrijk station', centreAt: [50.8279, 3.2649], stationAt: [50.8245, 3.2645] },
  { name: 'Leuven', centre: 'the Grote Markt', station: 'Leuven station', centreAt: [50.8790, 4.7010], stationAt: [50.8814, 4.7157] },
  { name: 'Mechelen', centre: 'the Grote Markt', station: 'Mechelen station', centreAt: [51.0282, 4.4803], stationAt: [51.0176, 4.4828] },
];

/** Where a public location comes from: one of the site's stations, or a city's main square. */
export type From = 'station' | 'centre';
/** One of them. Its key never leaves the list: a stored location keeps it. */
export interface Spot { name: string; lat: number; lon: number; from: From; key: string }
/** The site's public locations: the stations of the cities and the towns, without the halts of villages and suburbs near one of them, at Wikipedia's or iRail's
 *  coordinates rounded to about ten metres; then the cities' centres, at the run's own coordinates (house/hunt_places.py CENTRES). */
export const PUBLIC: readonly Spot[] = [
  { name: 'Aalst', lat: 50.9428, lon: 4.0397, from: 'station', key: 'aalst' },
  { name: 'Aarschot', lat: 50.9842, lon: 4.8239, from: 'station', key: 'aarschot' },
  { name: 'Antwerp-Berchem', lat: 51.1992, lon: 4.4322, from: 'station', key: 'antwerp-berchem' },
  { name: 'Antwerp-Central', lat: 51.2172, lon: 4.4211, from: 'station', key: 'antwerp-central' },
  { name: 'Bruges', lat: 51.1972, lon: 3.2167, from: 'station', key: 'bruges' },
  { name: 'Brussels Airport-Zaventem', lat: 50.8972, lon: 4.4847, from: 'station', key: 'brussels-airport' },
  { name: 'Brussels-Central', lat: 50.8455, lon: 4.3571, from: 'station', key: 'brussels-central' },
  { name: 'Brussels-Luxembourg', lat: 50.8389, lon: 4.3739, from: 'station', key: 'brussels-luxembourg' },
  { name: 'Brussels-Midi', lat: 50.8357, lon: 4.3363, from: 'station', key: 'brussels-midi' },
  { name: 'Brussels-North', lat: 50.8604, lon: 4.3617, from: 'station', key: 'brussels-north' },
  { name: 'Brussels-Schuman', lat: 50.8428, lon: 4.3817, from: 'station', key: 'brussels-schuman' },
  { name: 'Deinze', lat: 50.9783, lon: 3.5344, from: 'station', key: 'deinze' },
  { name: 'Denderleeuw', lat: 50.8919, lon: 4.0718, from: 'station', key: 'denderleeuw' },
  { name: 'Dendermonde', lat: 51.0228, lon: 4.1014, from: 'station', key: 'dendermonde' },
  { name: 'Diest', lat: 50.9933, lon: 5.0500, from: 'station', key: 'diest' },
  { name: 'Eeklo', lat: 51.1813, lon: 3.5745, from: 'station', key: 'eeklo' },
  { name: 'Genk', lat: 50.9671, lon: 5.4977, from: 'station', key: 'genk' },
  { name: 'Ghent-Dampoort', lat: 51.0564, lon: 3.7406, from: 'station', key: 'ghent-dampoort' },
  { name: 'Ghent-Sint-Pieters', lat: 51.0359, lon: 3.7107, from: 'station', key: 'ghent-sint-pieters' },
  { name: 'Halle', lat: 50.7339, lon: 4.2406, from: 'station', key: 'halle' },
  { name: 'Hasselt', lat: 50.9308, lon: 5.3276, from: 'station', key: 'hasselt' },
  { name: 'Kortrijk', lat: 50.8245, lon: 3.2645, from: 'station', key: 'kortrijk' },
  { name: 'Leuven', lat: 50.8815, lon: 4.7157, from: 'station', key: 'leuven' },
  { name: 'Lier', lat: 51.1358, lon: 4.5606, from: 'station', key: 'lier' },
  { name: 'Lokeren', lat: 51.1081, lon: 3.9878, from: 'station', key: 'lokeren' },
  { name: 'Mechelen', lat: 51.0175, lon: 4.4836, from: 'station', key: 'mechelen' },
  { name: 'Ostend', lat: 51.2282, lon: 2.9258, from: 'station', key: 'ostend' },
  { name: 'Oudenaarde', lat: 50.8501, lon: 3.6004, from: 'station', key: 'oudenaarde' },
  { name: 'Roeselare', lat: 50.9490, lon: 3.1304, from: 'station', key: 'roeselare' },
  { name: 'Sint-Niklaas', lat: 51.1715, lon: 4.1430, from: 'station', key: 'sint-niklaas' },
  { name: 'Sint-Truiden', lat: 50.8176, lon: 5.1767, from: 'station', key: 'sint-truiden' },
  { name: 'Tienen', lat: 50.8081, lon: 4.9258, from: 'station', key: 'tienen' },
  { name: 'Turnhout', lat: 51.3220, lon: 4.9374, from: 'station', key: 'turnhout' },
  { name: 'Vilvoorde', lat: 50.9244, lon: 4.4331, from: 'station', key: 'vilvoorde' },
  { name: 'Waregem', lat: 50.8925, lon: 3.4255, from: 'station', key: 'waregem' },
  { name: 'Wetteren', lat: 51.0016, lon: 3.8819, from: 'station', key: 'wetteren' },
  { name: 'Antwerp, Grote Markt', lat: 51.2213, lon: 4.3997, from: 'centre', key: 'antwerp-centre' },
  { name: 'Bruges, Markt', lat: 51.2085, lon: 3.2247, from: 'centre', key: 'bruges-centre' },
  { name: 'Brussels, Grand-Place', lat: 50.8467, lon: 4.3524, from: 'centre', key: 'brussels-centre' },
  { name: 'Ghent, Korenmarkt', lat: 51.0545, lon: 3.7219, from: 'centre', key: 'ghent-centre' },
  { name: 'Hasselt, Grote Markt', lat: 50.9295, lon: 5.3376, from: 'centre', key: 'hasselt-centre' },
  { name: 'Kortrijk, Grote Markt', lat: 50.8279, lon: 3.2649, from: 'centre', key: 'kortrijk-centre' },
  { name: 'Leuven, Grote Markt', lat: 50.8789, lon: 4.7010, from: 'centre', key: 'leuven-centre' },
  { name: 'Mechelen, Grote Markt', lat: 51.0282, lon: 4.4803, from: 'centre', key: 'mechelen-centre' },
];
