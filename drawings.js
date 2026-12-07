// Drawings shown on a machine's page (picture + part numbers). Keyed by Equipment ID.
// Source: Teka THZ 2250 manual, drawings 6.01.78-30145E and 30146E with their parts lists.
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
  ].map(function (r) { return { group: 'Teka manual', title: r[0], href: 'drawings/teka/' + r[1] + '.pdf' }; })
};

// Paddle changes (Mark 12/7): the spots on a machine whose changes are logged one by one, so the app can show how long
// each position really lasts. Numbers match the paddles drawing (Teka 30146E). count = how many of that part are on the
// mixer; those are logged as "how many" (wear guards) instead of one position at a time.
window.WEAR = {
  'NBT-MIXER': {
    hoursPerWeek: 28, // about 5 h a day Monday to Friday + 3 h Saturday
    img: 'drawings/teka-paddles-scrapers.png',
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
  }
};
