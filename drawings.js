// Drawings shown on a machine's page (picture + part numbers). Keyed by Equipment ID.
// Source: Teka THZ 2250 manual, drawings 6.01.78-30145E and 30146E with their parts lists; Rapid R1500 manual 5.1/5.3/5.4 (ST).
window.DRAWINGS = {
  'NBT-MIXER': [
    { title: 'Mixing arms', sub: 'Teka drawing 30145E. Find the arm on the picture, then the number in the list.', img: 'drawings/teka-arm-assembly.png',
      parts: [
        ['1', 'Mixing arm, upper', '0617148', '2'], ['2', 'Mixing arm, upper', '0617149', '2'], ['4', 'Mixing arm, upper', '0617151', '3'],
        ['5', 'Mixing arm, lower', '0625449', '1'], ['6', 'Mixing arm, lower', '0625450', '4'], ['7', 'Mixing arm, lower', '0625451', '1'], ['8', 'Mixing arm, lower', '0625452', '1'],
        ['9', 'Threaded plate', '0621443', '7'], ['10', 'Hex bolt M16 x 65', '1021657', '14'], ['11', 'Washer A17', '1010843', '14'],
        ['12', 'Hex bolt M16 x 45', '1011192', '2'], ['13', 'Inner scraper bracket', '0619483', '1'], ['15', 'Washer A17', '1010843', '2'],
        ['16', 'Outer scraper arm', '0616157', '1'], ['17', 'Compression spring', '0600297', '8'], ['18', 'Pin (for mixing arms)', '0601501', '8'],
        ['19', 'Set collar', '0601508', '8'], ['20', 'Set collar', '0606097', '8'], ['21', 'Compression spring disc', '0600362', '8'],
        ['22', 'Set screw', '0601518', '8'], ['23', 'Washer (for spring)', '0601082', '8'], ['24', 'Spacer plate', '0606329', '8'],
        ['25', 'Spacer pipe', '0606332', '8'], ['26', 'Fitted key', '1006422', '8'], ['27', 'Hex nut M20', '1018607', '8'], ['28', 'Hex nut M16', '1010841', '8'],
        ['29', 'Hex bolt M16 x 100', '1000970', '8'], ['30', 'Washer', '1003773', '8'], ['33', 'Hex bolt M10 x 90', '1004628', '1'], ['34', 'Hex nut M10', '1015345', '1'],
        ['35', 'Washer', '0620857', '2'], ['36', 'Hex bolt M12 x 80', '1011317', '1'], ['37', 'Hex nut M12', '1002377', '1']
      ] },
    { title: 'Paddles, scrapers and wear guards', sub: 'Teka drawing 30146E. Find the paddle on the picture, then the number in the list.', img: 'drawings/teka-paddles-scrapers.png',
      parts: [
        ['1', 'Outer scraper paddle', '0600806', '1'], ['2', 'Inner scraper paddle', '0615664', '1'], ['3', 'Mixing paddle (inside)', '0600708', '1'],
        ['4', 'Mixing paddle (outside). We buy a slightly different one: carbide, 0620351', '0620369', '1'], ['5 to 9', 'Mixing paddle', '0600708', '1 each'], ['10', 'Wear guard (for mixing arm)', '0621378', '7'],
        ['11', 'Fasteners for mixing paddle', 'Teka list 22.78-01961', '7'], ['12', 'Fasteners for outer scraper', 'Teka list 22.78-03139', '1'],
        ['13', 'Fasteners for inner scraper', 'Teka list 22.78-00369', '1']
      ] }
  ],
  // Strinestown Rapid R1500 (manual 5.1, 5.3, 5.4; Mark 12/8). T.O. = turned out, T.I. = turned in.
  'ST-MIXER': [
    { title: 'Mixing arms, paddles and scrapers', sub: 'Rapid R1500 manual 5.4. Find the arm on the picture, then the number in the list. Paddles sit 1/8" off the floor.', img: 'drawings/rapid-arms-paddles.png',
      parts: [
        ['1', 'Paddle arm, 800 long, std leg T.O.', 'c-mixarm-12 / leg c-mixleg-08', '1'], ['2', 'Paddle arm, 625 long, SHORT leg T.O. (paddle sits centered)', 'c-mixarm-11 / leg c-mixleg-06', '1'],
        ['3', 'Paddle arm, 452 long, std leg T.O.', 'c-mixarm-10 / leg c-mixleg-08', '1'], ['4', 'Outer scraper arm, 1052 taper, LONG scraper bracket', 'c-mixarm-15 / c-mixscr-06', '1'],
        ['5', 'Inner scraper, bolt-on bracket', 'c-mixscr-07', '1'], ['6', 'Paddle arm, 452 long, std leg T.O.', 'c-mixarm-10 / leg c-mixleg-08', '1'],
        ['7', 'Paddle arm, 625 long, std leg T.I.', 'c-mixarm-11 / leg c-mixleg-07', '1'], ['8', 'Paddle arm, 1006 long, std leg T.I.', 'c-mixarm-13 / leg c-mixleg-07', '1'],
        ['9', 'Paddle arm, 625 long, std leg T.O.', 'c-mixarm-11 / leg c-mixleg-08', '1'], ['10', 'Outer scraper arm, 1052 taper, std scraper bracket', 'c-mixarm-15 / c-mixscr-05', '1'],
        ['', 'Paddle, steel', 'c-mixpad-01', '7'], ['', 'Paddle, polyurethane (Standley: use over the moisture probes)', 'c-mixpad-03', ''],
        ['', 'Scraper, steel', 'c-mixscr-01', '3'], ['', 'Scraper, polyurethane', 'c-polscr-01', ''],
        ['', 'Leg wear sleeve, polyurethane, short', 'c-weasle-02', ''], ['', 'Leg wear sleeve, polyurethane, long', 'c-weasle-03', '']
      ] },
    { title: 'Arm springs and adjusting screws', sub: 'Rapid R1500 manual 5.3. Under the fiberglass rotor lid, one set per arm. Screw 4 sets the paddle height; springs get replaced yearly.', img: 'drawings/rapid-rotor-springs.png',
      parts: [
        ['1', 'Locating block', 'c-locblo-01', '9'], ['2', 'Grease nipple 1/8" BSP', 'c-grenip-01', '18'], ['3', 'Mixer spider shaft stop bracket', 'c-mixbra-06', '9'],
        ['4', 'Adjusting screw with 3/4" UNF locknut (paddle height)', 'c-adjscr-01 / f-nutunf-05', '9'], ['5', 'Mixer spider spring bracket', 'c-mixbra-02', '9'],
        ['6', 'Adjusting screw with 3/4" UNF locknut (spring)', 'c-adjscr-02 / f-nutunf-05', '9'], ['7', 'Top hat', 'c-tophat-02', '9'], ['8', 'Spring', 'c-spring-03', '9'],
        ['9', 'Spring seating', 'c-sprsea-02', '9'], ['10', 'Securing bolts 1/2" UNF x 4" + nuts', 'f-soch04-01 / f-nutUNF-02', '18'],
        ['11', 'Set screw 2" x 3/4" UNF', 'f-setUNF-09', '36'], ['12', 'Mixer spider shaft bracket', 'c-mixbra-05', '18']
      ] },
    { title: 'Discharge door', sub: 'Rapid R1500 manual 5.1. Keep a spare cylinder seal kit c-seakit-19 close by.', img: 'drawings/rapid-discharge-door.png',
      parts: [
        ['1', 'Female clevis with pin', 'c-pnecyl-50', '1'], ['2', 'Upper mounting bush with bracket', 'c-bustop-01 / c-bramou-01', '1'], ['3', 'Pneumatic cylinder', 'c-pnecyl-17', '1'],
        ['', 'Cylinder seal kit', 'c-seakit-19', '1'], ['4', 'Lower mounting bush', 'c-busbot-01', '1'], ['5', 'Door plate', 'c-doopla-03', '1'], ['6', 'Grub screws', 'f-scrm12-07', '2'],
        ['7', 'Two-piece bearing cover', 'c-beacov-01', '1'], ['8', 'Door scraper rubber', 'c-doorub-04', '1'],
        ['9', 'M16 x 60 bolts for flanged bearing, with nuts and washers', 'f-bolm16-06', '4'],
        ['10', 'Upper flanged bearing: housing, adapter sleeve, locating ring, spherical roller bearing', 'c-bea065-06, c-beasle-02, c-bearin-02, c-bea065-08', '1'],
        ['11', 'Door arm', 'c-mixarm-31', '1'], ['12', 'Curved sealing rubber', 'c-doorub-02', '1'], ['13', 'Door shaft', 'c-doosha-03', '1'],
        ['14', 'Door shaft spacer', 'c-spacer-04', '1'], ['15', 'Bolts for cover', 'f-setm08-01', '4'], ['16', 'Tapered bearing (bottom)', 'c-bea050-08', '1'], ['17', 'Bearing housing', 'c-beahou-01', '1']
      ] }
  ]
};

// Extra Teka manual pages shown as a collapsed "Teka manual" group in the mixer's Documents (title > text after the arrow).
window.DRAWINGS_FILES = {
  'NBT-MIXER': [
    ['Recommended lubricants', 'Recommended-lubricants'], ['Drive shaft operating instructions', 'Drive-shaft'],
    ['Mixing arm: commissioning info', 'Mixing-arm-commissioning'], ['Water assembly', 'Water-assembly'], ['Discharge gate', 'Discharge-gate'],
    ['Floor wear liner: drawing', 'Floor-wear-liner-drawing'], ['Floor wear liner: parts list', 'Floor-wear-liner-parts-list'],
    ['Mixer wiring diagrams', 'Wiring-diagrams'],
    ['Hydraulic valve block: drawing', 'Hydraulic-valve-block-drawing'], ['Hydraulic valve block: parts list', 'Hydraulic-valve-block-parts-list']
  ].map(function (r) { return { group: 'Teka manual', title: r[0], href: 'drawings/teka/' + r[1] + '.pdf' }; }),
  // Rapid R1500 manual (Strinestown), Mark 12/8
  'ST-MIXER': [
    ['Lubrication schedule and gearbox oil (4.7, 4.8)', 'Lubrication-and-oil'], ['Maintenance: paddles, wear plates, motor, cylinder (4.1 to 4.6)', 'Maintenance'],
    ['Parts lists with drawings (5.1 to 5.6)', 'Parts-lists'], ['Full manual (44 pages)', 'Full-manual']
  ].map(function (r) { return { group: 'Rapid manual', title: r[0], href: 'drawings/rapid/' + r[1] + '.pdf' }; })
};

// Paddle changes (Mark 12/7): the spots on a machine whose changes are logged one by one, so the app can show how long
// each position really lasts. Numbers match the paddles drawing (Teka 30146E). count = how many of that part are on the
// mixer; those are logged as "how many" (wear guards) instead of one position at a time.
window.WEAR = {
  'NBT-MIXER': {
    hoursPerWeek: 28, // about 5 h a day Monday to Friday + 3 h Saturday
    img: 'drawings/teka-paddles-numbers.png', // Teka's top view with the extra numbers whited out (Mark 12/11: keep the real drawing)
    detail: 'drawings/teka-paddles-top.png drawings/teka-paddles-scrapers-upright.png', // Teka's drawings with part numbers, one tap away
    spots: [
      { pos: '1', name: 'Outer scraper', part: '0600806' },
      { pos: '2', name: 'Inner scraper', part: '0615664' },
      { pos: '3', name: 'Paddle (inside)', part: '0600708' },
      { pos: '4', name: 'Carbide paddle (outside)', part: '0620351' },
      { pos: '5', name: 'Paddle', part: '0600708' },
      { pos: '6', name: 'Paddle', part: '0600708' },
      { pos: '7', name: 'Paddle', part: '0600708' },
      { pos: '8', name: 'Paddle', part: '0600708' },
      { pos: '9', name: 'Paddle', part: '0600708' },
      { pos: '10', name: 'Arm wear guards', part: '0621378', count: 7 }
    ]
  },
  // Strinestown Rapid R1500: numbers match the arms drawing (manual 5.4). Steel paddles/scrapers assumed (poly ones: c-mixpad-03 / c-polscr-01).
  'ST-MIXER': {
    hoursPerWeek: 17.5, // about 3.5 h a day Monday to Friday
    img: 'drawings/rapid-arms-paddles.png',
    spots: [
      { pos: '1', name: 'Paddle (800 arm)', part: 'c-mixpad-01' },
      { pos: '2', name: 'Paddle (625 arm, short leg)', part: 'c-mixpad-01' },
      { pos: '3', name: 'Paddle (452 arm)', part: 'c-mixpad-01' },
      { pos: '4', name: 'Outer scraper (long bracket)', part: 'c-mixscr-01' },
      { pos: '5', name: 'Inner scraper', part: 'c-mixscr-01' },
      { pos: '6', name: 'Paddle (452 arm)', part: 'c-mixpad-01' },
      { pos: '7', name: 'Paddle (625 arm)', part: 'c-mixpad-01' },
      { pos: '8', name: 'Paddle (1006 arm)', part: 'c-mixpad-01' },
      { pos: '9', name: 'Paddle (625 arm)', part: 'c-mixpad-01' },
      { pos: '10', name: 'Outer scraper (std bracket)', part: 'c-mixscr-01' }
    ]
  }
};
