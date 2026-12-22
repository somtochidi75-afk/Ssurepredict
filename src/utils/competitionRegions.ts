// Regional classification for Football and Basketball competitions
// used by both backend endpoints and the multi-select All Competitions filter.

export type CompetitionRegion =
  | 'Europe'
  | 'Middle East & Asia'
  | 'Americas'
  | 'Africa'
  | 'International'
  | 'North America'
  | 'Oceania'
  | 'Other';

export const FOOTBALL_REGION_ORDER: CompetitionRegion[] = [
  'Europe',
  'Middle East & Asia',
  'Americas',
  'Africa',
  'International',
  'Other',
];

export const BASKETBALL_REGION_ORDER: CompetitionRegion[] = [
  'North America',
  'Europe',
  'Oceania',
  'International',
  'Other',
];

export function getCompetitionRegion(
  competitionId: string,
  competitionName: string,
  sport: 'football' | 'basketball' = 'football'
): CompetitionRegion {
  const id = String(competitionId || '').toLowerCase();
  const name = String(competitionName || '').toLowerCase();

  if (sport === 'basketball') {
    if (
      id.includes('nba') ||
      id.includes('wnba') ||
      id.includes('college-basketball') ||
      id.includes('ncaa') ||
      name.includes('nba') ||
      name.includes('wnba') ||
      name.includes('ncaa') ||
      name.includes('g league')
    ) {
      return 'North America';
    }
    if (id.includes('euroleague') || id.includes('eurocup') || name.includes('euro')) {
      return 'Europe';
    }
    if (id.includes('nbl') || name.includes('nbl') || name.includes('australia')) {
      return 'Oceania';
    }
    if (id.includes('fiba') || id.includes('olympic') || id.includes('world') || name.includes('fiba') || name.includes('olympic')) {
      return 'International';
    }
    return 'Other';
  }

  // Football regions
  if (
    id.startsWith('ksa.') ||
    id.startsWith('jpn.') ||
    id.startsWith('kor.') ||
    id.startsWith('chn.') ||
    id.startsWith('ind.') ||
    id.startsWith('aus.') ||
    id.startsWith('uae.') ||
    id.startsWith('qat.') ||
    id.startsWith('afc.') ||
    name.includes('saudi') ||
    name.includes('afc ') ||
    name.includes('j.league') ||
    name.includes('j1 ') ||
    name.includes('k league') ||
    name.includes('chinese') ||
    name.includes('indian super') ||
    name.includes('a-league') ||
    name.includes('australia')
  ) {
    return 'Middle East & Asia';
  }

  if (
    id.startsWith('bra.') ||
    id.startsWith('arg.') ||
    id.startsWith('mex.') ||
    id.startsWith('usa.') ||
    id.startsWith('col.') ||
    id.startsWith('chi.') ||
    id.startsWith('conmebol.') ||
    id.startsWith('concacaf.') ||
    name.includes('brasileir') ||
    name.includes('brazil') ||
    name.includes('argentin') ||
    name.includes('liga mx') ||
    name.includes('mexican') ||
    name.includes('mls') ||
    name.includes('major league soccer') ||
    name.includes('libertadores') ||
    name.includes('sudamericana') ||
    name.includes('recopa') ||
    name.includes('colombi') ||
    name.includes('chile') ||
    name.includes('concacaf')
  ) {
    return 'Americas';
  }

  if (
    id.startsWith('caf.') ||
    id.startsWith('nga.') ||
    id.startsWith('rsa.') ||
    id.startsWith('egy.') ||
    id.startsWith('mar.') ||
    id.startsWith('gha.') ||
    id.startsWith('ken.') ||
    id.startsWith('tun.') ||
    id.startsWith('alg.') ||
    name.includes('caf ') ||
    name.includes('npfl') ||
    name.includes('nigerian') ||
    name.includes('nigeria') ||
    name.includes('south african') ||
    name.includes('psl') ||
    name.includes('premiership') && name.includes('south africa') ||
    name.includes('egypt') ||
    name.includes('botola') ||
    name.includes('morocc') ||
    name.includes('africa') ||
    name.includes('afcon')
  ) {
    return 'Africa';
  }

  if (
    id.startsWith('fifa.') ||
    id.includes('world') ||
    id.includes('olympic') ||
    name.includes('friendly') ||
    name.includes('fifa') ||
    name.includes('world cup') ||
    name.includes('olympic')
  ) {
    return 'International';
  }

  if (
    id.startsWith('eng.') ||
    id.startsWith('esp.') ||
    id.startsWith('ger.') ||
    id.startsWith('ita.') ||
    id.startsWith('fra.') ||
    id.startsWith('ned.') ||
    id.startsWith('por.') ||
    id.startsWith('sco.') ||
    id.startsWith('bel.') ||
    id.startsWith('tur.') ||
    id.startsWith('gre.') ||
    id.startsWith('aut.') ||
    id.startsWith('sui.') ||
    id.startsWith('den.') ||
    id.startsWith('nor.') ||
    id.startsWith('swe.') ||
    id.startsWith('rus.') ||
    id.startsWith('uefa.') ||
    name.includes('premier league') ||
    name.includes('english') ||
    name.includes('laliga') ||
    name.includes('la liga') ||
    name.includes('spanish') ||
    name.includes('bundesliga') ||
    name.includes('german') ||
    name.includes('serie a') ||
    name.includes('serie b') ||
    name.includes('italian') ||
    name.includes('ligue 1') ||
    name.includes('ligue 2') ||
    name.includes('french') ||
    name.includes('uefa') ||
    name.includes('champions league') ||
    name.includes('europa') ||
    name.includes('eredivisie') ||
    name.includes('dutch') ||
    name.includes('portug') ||
    name.includes('scottish') ||
    name.includes('belgian') ||
    name.includes('turkish') ||
    name.includes('super lig') ||
    name.includes('greek') ||
    name.includes('austria') ||
    name.includes('swiss') ||
    name.includes('danish') ||
    name.includes('norw') ||
    name.includes('swed') ||
    name.includes('russian') ||
    name.includes('fa cup') ||
    name.includes('carabao') ||
    name.includes('efl') ||
    name.includes('copa del rey') ||
    name.includes('dfb') ||
    name.includes('coppa italia') ||
    name.includes('coupe de france')
  ) {
    return 'Europe';
  }

  return 'Other';
}
