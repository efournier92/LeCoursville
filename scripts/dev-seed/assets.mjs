/**
 * Curated public-domain media catalog for the dev seed (UI-008). Every item
 * pins its source URL and published checksum so staging and seeding are
 * deterministic. The matching license record is scripts/dev-seed/LICENSE_LEDGER.md.
 */

const PD_DEED = 'http://creativecommons.org/licenses/publicdomain/';
const PD_MARK = 'https://creativecommons.org/publicdomain/mark/1.0/';
const CC0_URL = 'https://creativecommons.org/publicdomain/zero/1.0/';

const PRELINGER_ATTRIBUTION = 'Prelinger Archives, Internet Archive';
const LOC_JUKEBOX_ATTRIBUTION = 'Library of Congress National Jukebox via Internet Archive';
const IA78_ATTRIBUTION = 'Internet Archive 78 RPM Collection';
const CMA_ATTRIBUTION = 'Cleveland Museum of Art Open Access';

function uniqueFileName(title, extension, used) {
  const base = String(title)
    .replace(/[\/\\:*?"<>|\[\]]/g, ' ')
    .replace(/\(\s+/g, '(')
    .replace(/\s+\)/g, ')')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^\.+|\.+$/g, '');
  let fileName = `${base}${extension}`;
  let counter = 2;
  while (used.has(fileName.toLowerCase())) {
    fileName = `${base} (${counter})${extension}`;
    counter += 1;
  }
  used.add(fileName.toLowerCase());
  return fileName;
}

function iaVideo(item, usedNames) {
  return {
    ...item,
    sourcePage: `https://archive.org/details/${item.identifier}`,
    sourceUrl: `https://archive.org/download/${item.identifier}/${item.archiveFile}`,
    license: 'Public domain',
    licenseUrl: PD_DEED,
    attribution: PRELINGER_ATTRIBUTION,
    contentType: 'video/mp4',
    extension: '.mp4',
    fileName: uniqueFileName(item.title, '.mp4', usedNames),
  };
}

function iaAudio(item, usedNames) {
  const isLoc = item.identifier.startsWith('loc-jukebox-');
  return {
    ...item,
    sourcePage: `https://archive.org/details/${item.identifier}`,
    sourceUrl: `https://archive.org/download/${item.identifier}/${item.archiveFile}`,
    license: 'Public domain',
    licenseUrl: isLoc ? PD_MARK : PD_DEED,
    attribution: isLoc ? LOC_JUKEBOX_ATTRIBUTION : IA78_ATTRIBUTION,
    contentType: 'audio/mpeg',
    extension: '.mp3',
    fileName: uniqueFileName(item.title, '.mp3', usedNames),
  };
}

function audioAlbum(title, date, items) {
  const usedNames = new Set();
  return {
    title,
    artist: 'Various Artists',
    date,
    folderName: title,
    items: items.map((item) => iaAudio(item, usedNames)),
  };
}

function photoAlbum(title, items) {
  return { title, folderName: title, items };
}

function photo(identifier, title, creator, creationDate, location, year, isYearCirca, sortOrder, slug) {
  return {
    identifier,
    accessionNumber: identifier,
    title,
    creator,
    creationDate,
    location,
    year,
    isYearCirca,
    sortOrder,
    fileName: `${String(sortOrder).padStart(2, '0')}-${slug}.jpg`,
    sourcePage: `https://clevelandart.org/art/${identifier}`,
    sourceUrl: `https://openaccess-cdn.clevelandart.org/${identifier}/${identifier}_web.jpg`,
    license: 'CC0 1.0 Universal',
    licenseUrl: CC0_URL,
    attribution: CMA_ATTRIBUTION,
    shareLicenseStatus: 'CC0',
    contentType: 'image/jpeg',
    extension: '.jpg',
  };
}

const videoNames = new Set();

export const VIDEOS = [
  {
    identifier: 'Nabisco_2',
    title: 'Nabisco Bumper',
    date: '1950s (source metadata undated)',
    creator: 'Nabisco',
    duration: 10.51,
    archiveFile: 'Nabisco_2_512kb.mp4',
    bytes: 769081,
    md5: 'b34dca440ed47741cb8a0a279f519387',
  },
  {
    identifier: 'MovieTra1934',
    title: "Movie Trailers (\"Mother's Day, May 13, 1934\" Promotion)",
    date: '1934',
    creator: 'Unknown',
    duration: 48.91,
    archiveFile: 'MovieTra1934_512kb.mp4',
    bytes: 3602932,
    md5: 'b9fc6c6cd27d3cdaa935ca99e48dfc40',
  },
  {
    identifier: 'Oldsmobi1941_2',
    title: 'Oldsmobile Presents the B-44 (1942 Oldsmobile Playlets)',
    date: '1941',
    creator: 'Unknown',
    duration: 49.71,
    archiveFile: 'Oldsmobi1941_2_512kb.mp4',
    bytes: 3616577,
    md5: 'ae6feafadd7d648dbd0998edf025bd59',
  },
  {
    identifier: 'LargestR1950',
    title: '[Largest Radio Transmitter Is Dedicated]',
    date: '1950s',
    creator: 'Universal-International Newsreel',
    duration: 53.32,
    archiveFile: 'LargestR1950_512kb.mp4',
    bytes: 3859811,
    md5: 'bc0c7d2f84446d4c2a6e525b34deaa29',
  },
  {
    identifier: 'soundie_2',
    title: 'Soundie - Our Teacher',
    date: '1943',
    creator: 'Unknown (features Henny Youngman)',
    duration: 162.29,
    archiveFile: 'soundie_2_512kb.mp4',
    bytes: 11789067,
    md5: 'e4538335fb0fb361d88b3e84a0b4b5af',
  },
  {
    identifier: 'Californ1929',
    title: '[California State Highway 101 Opening]',
    date: '1929',
    creator: 'Unknown',
    duration: 222.52,
    archiveFile: 'Californ1929_512kb.mp4',
    bytes: 15607939,
    md5: '433e0d8fa2641068fbd05243b7ec2614',
  },
  {
    identifier: 'EarlySet1940',
    title: 'Early Settlers of New England (Salem 1626-1629)',
    date: '1940',
    creator: 'Encyclopaedia Britannica Films',
    duration: 353.98,
    archiveFile: 'EarlySet1940_512kb.mp4',
    bytes: 24939122,
    md5: '9a0eb0c07b9071e0b8a8e124e5ae6011',
  },
  {
    identifier: 'max_fleischer_news_sketches',
    title: 'Max Fleischer News Sketches',
    date: 'ca. 1944-1945',
    creator: 'Unknown',
    duration: 397.26,
    archiveFile: 'max_fleischer_news_sketches_512kb.mp4',
    bytes: 28869838,
    md5: '5b02f905fd2b333a680290b281825139',
  },
  {
    identifier: 'Kinogramca.',
    title: '[Kinograms Newsreel]',
    date: 'ca. 1925',
    creator: 'Kinograms',
    duration: 403.67,
    archiveFile: 'Kinogramca._512kb.mp4',
    bytes: 28484027,
    md5: '747375e93cda914e3fa8c6af31fa5e8b',
  },
  {
    identifier: 'WathenCo48',
    title: '[Amateur Film: Wathen Collection: Niagara Falls and Austin, Texas]',
    date: 'ca. 1947-48',
    creator: 'Unknown',
    duration: 490.39,
    archiveFile: 'WathenCo48_512kb.mp4',
    bytes: 34087099,
    md5: '81be68b707faa6636359ff7ccf9a0393',
  },
  {
    identifier: 'ParkCons1938',
    title: 'Park Conscious',
    date: '1938',
    creator: 'U.S. Dept. of Agriculture',
    duration: 461.62,
    archiveFile: 'ParkCons1938_512kb.mp4',
    bytes: 33376894,
    md5: 'c200ae081c57481b7c984759d447ce46',
  },
  {
    identifier: 'CaseofSp1940',
    title: 'Case of Spring Fever, A',
    date: '1940',
    creator: 'Handy (Jam) Organization',
    duration: 496.66,
    archiveFile: 'CaseofSp1940_512kb.mp4',
    bytes: 35121606,
    md5: 'b46aab7a1a5f06883487c455349667a2',
  },
].map((item) => iaVideo(item, videoNames));

export const AUDIO_ALBUMS = [
  audioAlbum('Old-Time Fiddle & Dance Tunes', '1906-1924', [
    {
      identifier: 'EDIS-SRP-0195-13',
      title: 'Opera reel with calls',
      artist: 'Jasper Bisbee and Beulah Bisbee',
      date: '1924',
      duration: 244.34,
      archiveFile: 'EDIS-SRP-0195-13.mp3',
      bytes: 2932091,
      md5: '7ff50e3e76890ed3d34acd3378b8f11d',
    },
    {
      identifier: 'loc-jukebox-650140-medley-of-reels-jigs-and-hornpipes',
      title: 'Medley of reels, jigs, and hornpipes',
      artist: 'Walter Biedermann',
      date: '1914',
      duration: 200.65,
      archiveFile: 'jukebox-650140_medley-of-reels-jigs-and-hornpipes.mp3',
      bytes: 6421569,
      md5: '80105436f4aa80c78f362903acb2db78',
    },
    {
      identifier: 'loc-jukebox-249492-miss-mcleod-s-reel',
      title: "Miss McLeod's reel",
      artist: 'Victor Dance Orchestra',
      date: '1906',
      duration: 238.39,
      archiveFile: 'jukebox-249492_miss-mcleod-s-reel.mp3',
      bytes: 7629683,
      md5: 'd757f186f26352cde415a938c5e867b9',
    },
    {
      identifier: 'loc-jukebox-670120-the-virgina-reel',
      title: 'The Virginia Reel',
      sourceTitle: 'The Virgina reel',
      artist: 'Frank Quinn and John Muller',
      date: '1923',
      duration: 183.85,
      archiveFile: 'jukebox-670120_the-virgina-reel.mp3',
      bytes: 5884073,
      md5: '18b2c0415b515322c22f0631baabacf0',
    },
    {
      identifier: 'loc-jukebox-669476-job-of-journey-work',
      title: 'Job of journey work',
      artist: 'Tom Ennis',
      date: '1922',
      duration: 172.23,
      archiveFile: 'jukebox-669476_job-of-journey-work.mp3',
      bytes: 5512089,
      md5: '79ac0ab58d6e655db20a9ad9a49f305c',
    },
  ]),
  audioAlbum('Mountain Ballads & Parlor Songs', '1909-1926', [
    {
      identifier: 'osouth1926',
      title: 'Old Southern Schottische',
      artist: "Henry Ford's Old Time Dance Orchestra",
      date: '1926',
      duration: 242,
      archiveFile: 'osouth1926.mp3',
      bytes: 1259292,
      md5: '22399e49ba4bc4c638e83966b58e20b1',
    },
    {
      identifier: 'loc-jukebox-70958-the-prisoner-s-song',
      title: "The prisoner's song",
      artist: 'Vernon Dalhart',
      date: '1924',
      duration: 179.83,
      archiveFile: 'jukebox-70958_the-prisoner-s-song.mp3',
      bytes: 2877483,
      md5: '0e2122c3782b0269f0763cb0ba8ea37c',
    },
    {
      identifier: 'loc-jukebox-70950-boll-weevil-blues',
      title: 'Boll weevil blues',
      artist: 'Vernon Dalhart',
      date: '1924',
      duration: 173.72,
      archiveFile: 'jukebox-70950_boll-weevil-blues.mp3',
      bytes: 2779680,
      md5: '98b9ef8cfb335509aeb05d5a13e1413b',
    },
    {
      identifier: 'loc-jukebox-127728-when-you-and-i-were-young-maggie',
      title: 'When you and I were young, Maggie',
      artist: 'Unknown Artist (LOC performer/participant metadata: George Washington Johnson)',
      date: '1909',
      duration: 168.67,
      archiveFile: 'jukebox-127728_when-you-and-i-were-young-maggie.mp3',
      bytes: 2699226,
      md5: 'c7ab15babd64d661a19a5beccc614d20',
    },
    {
      identifier: 'loc-jukebox-128145-within-a-mile-of-edinboro-town',
      title: "Within a mile of Edinboro' town",
      artist: 'Lucy Isabelle Marsh',
      date: '1911',
      duration: 174.11,
      archiveFile: 'jukebox-128145_within-a-mile-of-edinboro-town.mp3',
      bytes: 2785949,
      md5: 'c914eb23027b67657fba32026c62c0e3',
    },
  ]),
  audioAlbum('Sacred & Jubilee Songs', '1902-1921', [
    {
      identifier: 'EDIS-SRP-0196-01',
      title: 'Swing low, sweet chariot',
      artist: 'The Southern Four',
      date: '1921',
      duration: 253.8,
      archiveFile: 'EDIS-SRP-0196-01.mp3',
      bytes: 3045567,
      md5: 'd613a4defadeb782c26b357ce0b5136b',
    },
    {
      identifier: 'loc-jukebox-751509-hymn-to-the-madonna',
      title: 'Hymn to the Madonna',
      artist: 'Columbia Oratorio Chorus',
      date: '1916',
      duration: 221.05,
      archiveFile: 'jukebox-751509_hymn-to-the-madonna.mp3',
      bytes: 7074600,
      md5: 'a1ad51e5e9e3a2c16e2870049677eb79',
    },
    {
      identifier: 'loc-jukebox-711465-battle-hymn-of-the-republic',
      title: 'Battle hymn of the Republic',
      artist: 'Unknown Artist (LOC performer/participant metadata: Julia Ward Howe)',
      date: '1916',
      duration: 203.1,
      archiveFile: 'jukebox-711465_battle-hymn-of-the-republic.mp3',
      bytes: 6500145,
      md5: 'bd2e9dd9d185269057535ad3b042dad6',
    },
    {
      identifier: 'loc-jukebox-122583-the-old-time-religion',
      title: 'The old-time religion',
      artist: 'Haydn Quartet',
      date: '1906',
      duration: 166.27,
      archiveFile: 'jukebox-122583_the-old-time-religion.mp3',
      bytes: 1330593,
      md5: '56a4c751f1a9f40203459411fead674b',
    },
    {
      identifier: 'nearer1902',
      title: 'Nearer my God to Thee',
      artist: 'Edison Concert Band',
      date: '1902',
      duration: 136,
      archiveFile: 'nearer1902_64kb.mp3',
      bytes: 1094762,
      md5: 'cee42bef310bd48a8d035a65baa80c80',
    },
  ]),
  audioAlbum('Early Blues & Work Songs', '1916-1924', [
    {
      identifier: 'loc-jukebox-670192-gulf-coast-blues',
      title: 'Gulf Coast blues',
      artist: 'Bessie Smith',
      date: '1923',
      duration: 186.51,
      archiveFile: 'jukebox-670192_gulf-coast-blues.mp3',
      bytes: 5969430,
      md5: '873bb06f9846cdea6f631812c44f880b',
    },
    {
      identifier: 'loc-jukebox-672304-chicago-bound-blues',
      title: 'Chicago bound blues',
      artist: 'Bessie Smith',
      date: '1923',
      duration: 200.7,
      archiveFile: 'jukebox-672304_chicago-bound-blues.mp3',
      bytes: 6423240,
      md5: 'c9798d2f4b3331153a8c7a64ffd20f24',
    },
    {
      identifier: 'loc-jukebox-674047-house-rent-blues',
      title: 'House rent blues',
      artist: 'Bessie Smith',
      date: '1924',
      duration: 187.04,
      archiveFile: 'jukebox-674047_house-rent-blues.mp3',
      bytes: 5986055,
      md5: '32156afcfb693389e47a56f34a172cd3',
    },
    {
      identifier: 'EDIS-SRP-0196-03',
      title: 'Lonesome road blues',
      artist: 'The Blue Ridge Duo',
      date: '1924',
      duration: 205.89,
      archiveFile: 'EDIS-SRP-0196-03.mp3',
      bytes: 2470664,
      md5: '958f23ed3df64a6b3359e9d35b77b9ed',
    },
    {
      identifier: 'loc-jukebox-19795-joe-turner-blues-medley',
      title: "'Joe Turner blues' medley",
      artist: 'Victor Military Band',
      date: '1916',
      duration: 182.55,
      archiveFile: 'jukebox-19795_joe-turner-blues-medley.mp3',
      bytes: 2921163,
      md5: 'b8dab8133fa0c3a2bfd98aa76ec72bbc',
    },
  ]),
];

export const PHOTO_ALBUMS = [
  photoAlbum('Yosemite and Niagara - Early American Landscapes', [
    photo('1992.12', 'Bridal Veil, Yosemite', 'Carleton E. Watkins (American, 1829\u20131916)', '1865\u201366', 'Yosemite, California', 1865, true, 1, 'bridal-veil-yosemite'),
    photo('1995.78', 'Cathedral Rocks and Reflections, Yosemite', 'Charles Leander Weed (American, 1824\u20131903)', '1864', 'Yosemite, California', 1864, false, 2, 'cathedral-rocks-and-reflections-yosemite'),
    photo('1990.133', 'Valley of the Yosemite, from Rocky Ford', 'Eadweard J. Muybridge (American, 1830\u20131904)', '1872', 'Yosemite, California', 1872, false, 3, 'valley-of-the-yosemite-from-rocky-ford'),
    photo('2002.44', 'The Domes, from the Sentinel Domes, Yosemite', 'Carleton E. Watkins (American, 1829\u20131916)', 'c. 1865\u20131866', 'Yosemite, California', 1865, true, 4, 'the-domes-from-the-sentinel-domes-yosemite'),
    photo('2002.43', 'Yosemite Valley from Mariposa Trail', 'Charles Leander Weed (American, 1824\u20131903)', 'c. 1865', 'Yosemite, California', 1865, true, 5, 'yosemite-valley-from-mariposa-trail'),
    photo('1974.47', 'Yosemite Falls', 'Eadweard J. Muybridge (American, 1830\u20131904)', '1868', 'Yosemite, California', 1868, false, 6, 'yosemite-falls'),
    photo('1993.25', 'Falls of Niagara', 'Alexander Henderson (Canadian, 1831\u20131913)', '1860s', 'Niagara Falls', 1860, true, 7, 'falls-of-niagara'),
  ]),
  photoAlbum('City Streets and Shopfronts 1855-1910', [
    photo('1985.115', 'Rue de la Montagne-Sainte-Genevi\u00e8ve', 'Eug\u00e8ne Atget (French, 1857\u20131927)', '1898', 'Paris, France', 1898, false, 1, 'rue-de-la-montagne-sainte-genevieve'),
    photo('1984.24', 'Rue de la Ferronnerie', 'Charles Marville (French, 1813\u20131879)', 'c. 1865', 'Paris, France', 1865, true, 2, 'rue-de-la-ferronnerie'),
    photo('2021.214', 'Louvre, Fa\u00e7ade rue de Rivoli, Paris', '\u00c9douard Baldus (French, 1813\u20131889)', '1855', 'Paris, France', 1855, false, 3, 'louvre-facade-rue-de-rivoli-paris'),
    photo('2019.51', 'An Old Clothes Shop, Seven Dials', 'John Thomson (Scottish, 1837\u20131921)', '1877', 'London, England', 1877, false, 4, 'an-old-clothes-shop-seven-dials'),
    photo('2022.78', 'Street Advertising', 'John Thomson (Scottish, 1837\u20131921)', '1876\u201377', 'London, England', 1876, true, 5, 'street-advertising'),
    photo('2019.188', 'India. Ceylon. Colombo. Street Scene, after photo by Dr. Kurt Boeck', 'Photoglob Co. (Zurich, active c. 1890\u20131910)', 'c. 1890\u20131910', 'Colombo, Ceylon', 1890, true, 6, 'india-ceylon-colombo-street-scene'),
    photo('2019.187', 'India. Calcutta. Upper Chitpore Road (A), after photo by Dr. Kurt Boeck', 'Photoglob Co. (Zurich, active c. 1890\u20131910)', 'c. 1890\u20131910', 'Calcutta, India', 1890, true, 7, 'india-calcutta-upper-chitpore-road'),
  ]),
  photoAlbum('Rails, Bridges and Waterways', [
    photo('2002.50', 'Hemlock Forest, Lehigh Valley Railroad', 'William H. Rau (American, 1855\u20131920)', 'c. 1895', 'Lehigh Valley, Pennsylvania', 1895, true, 1, 'hemlock-forest-lehigh-valley-railroad'),
    photo('1988.88', 'Bear Lake, LVRR', 'William H. Rau (American, 1855\u20131920)', 'c. 1898\u201399', 'Bear Lake, Pennsylvania', 1898, true, 2, 'bear-lake-lvrr'),
    photo('1996.242', 'Pont-de-Buis, on the Doufine, France', 'Jules DuClos (French, 1824\u20131879)', 'c. 1865', 'France', 1865, true, 3, 'pont-de-buis-on-the-doufine-france'),
    photo('2021.55', "Chemin de fer de Toulouse \u00e0 Bayonne. Pont de l'Aran (en trois arches de 17m d'ouverture chacune). Situation des travaux au 21 juillet 1861", '\u00c9douard Baldus (French, 1813\u20131889)', '1861', 'France', 1861, false, 4, 'chemin-de-fer-toulouse-bayonne-pont-de-l-aran'),
    photo('1990.33', "The Miners' Bridge, on the Llugwy, North Wales", 'R\u006fger Fenton (British, 1819\u20131869)', '1857', 'North Wales', 1857, false, 5, 'the-miners-bridge-on-the-llugwy-north-wales'),
    photo('1987.130', 'The Bridge of Palalda (near Amelieles-Bains)', 'Gustave Le Gray (French, 1820\u20131884)', '1851\u201352', 'France', 1851, true, 6, 'the-bridge-of-palalda-near-amelieles-bains'),
    photo('1991.283', 'Military Bridge, Across the Chickahominy, Virginia', 'David B. Woodbury (American, 1866)', '1862', 'Virginia, USA', 1862, false, 7, 'military-bridge-across-the-chickahominy-virginia'),
  ]),
  photoAlbum('Still Life and Decorative Objects', [
    photo('1974.1', 'Still Life with Herrings', 'Jean-Sim\u00e9on Chardin (French, 1699\u20131779)', 'c. 1735', null, 1735, true, 1, 'still-life-with-herrings'),
    photo('1980.6', 'Still Life with Sweets', 'Juan van der Hamen y L\u00e9on (Spanish, 1596\u20131631)', '1622', null, 1622, false, 2, 'still-life-with-sweets'),
    photo('1983.97', 'Still Life with Fish, Bread, and Kettle', 'Luis Mel\u00e9ndez (Spanish, 1716\u20131780)', 'c. 1772', null, 1772, true, 3, 'still-life-with-fish-bread-and-kettle'),
    photo('1962.292', 'Wineglass and a Bowl of Fruit', 'Willem Kalf (Dutch, 1619\u20131693)', '1663', null, 1663, false, 4, 'wineglass-and-a-bowl-of-fruit'),
    photo('1940.228', 'Teapot', 'Nathaniel Hurd (American, 1730\u20131778)', 'c. 1755\u201360', null, 1755, true, 5, 'teapot'),
    photo('1966.500.1', 'Covered Teapot', 'Feodor Ivanovich R\u00fcckert (Russian, 1840\u20131917)', '1887\u201396', null, 1887, true, 6, 'covered-teapot'),
    photo('1955.140', 'Still Life with Birds and Fruit', 'Giovanna Garzoni (Italian, 1600\u20131670)', 'c. 1650', null, 1650, true, 7, 'still-life-with-birds-and-fruit'),
  ]),
];
