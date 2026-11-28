// SPDX-License-Identifier: CC-BY-SA-4.0
// Sources of the dynamic workouts. The page cites them as [n] in the sentence they support; each entry says
// which athletes were studied where that is not cyclists. Links: DOI or PubMed, checked 2026-11-28.

export const SOURCES = {
  1: { t: 'Seiler S, Kjerland GØ (2006). Quantifying training intensity distribution in elite endurance athletes: is there evidence for an “optimal” distribution? Scand J Med Sci Sports 16(1):49–56. (Cross-country skiers.)', u: 'https://pubmed.ncbi.nlm.nih.gov/16430681/' },
  2: { t: 'Allen H, Coggan AR, McGregor S (2019). Training and Racing with a Power Meter, 3rd ed. VeloPress.', u: '' },
  3: { t: 'Buchheit M, Laursen PB (2013). High-intensity interval training, solutions to the programming puzzle. Part I: cardiopulmonary emphasis. Sports Med 43(5):313–338.', u: 'https://pubmed.ncbi.nlm.nih.gov/23539308/' },
  4: { t: 'Skiba PF, Chidnok W, Vanhatalo A, Jones AM (2012). Modeling the expenditure and reconstitution of work capacity above critical power. Med Sci Sports Exerc 44(8):1526–1532.', u: 'https://pubmed.ncbi.nlm.nih.gov/22382171/' },
  5: { t: 'Skiba PF, Fulford J, Clarke DC, Vanhatalo A, Jones AM (2015). Intramuscular determinants of the ability to recover work capacity above critical power. Eur J Appl Physiol 115(4):703–713.', u: 'https://pubmed.ncbi.nlm.nih.gov/25425258/' },
  6: { t: 'Jones AM, Vanhatalo A (2017). The “critical power” concept: applications to sports performance with a focus on intermittent high-intensity exercise. Sports Med 47(Suppl 1):65–78.', u: 'https://pubmed.ncbi.nlm.nih.gov/28332113/' },
  7: { t: 'Seiler S, Jøranson K, Olesen BV, Hetlelid KJ (2013). Adaptations to aerobic interval training: interactive effects of exercise intensity and total work duration. Scand J Med Sci Sports 23(1):74–83.', u: 'https://pubmed.ncbi.nlm.nih.gov/21812820/' },
  8: { t: 'Rønnestad BR, Hansen J, Vegge G, Tønnessen E, Slettaløkken G (2015). Short intervals induce superior training adaptations compared with long intervals in cyclists – an effort-matched approach. Scand J Med Sci Sports 25(2):143–151.', u: 'https://doi.org/10.1111/sms.12165' },
  9: { t: 'Rønnestad BR, Hansen J, Nygaard H, Lundby C (2020). Superior performance improvements in elite cyclists following short-interval vs effort-matched long-interval training. Scand J Med Sci Sports 30(5):849–857.', u: 'https://doi.org/10.1111/sms.13627' },
  10: { t: 'Helgerud J et al. (2007). Aerobic high-intensity intervals improve VO2max more than moderate training. Med Sci Sports Exerc 39(4):665–671. (Runners.)', u: 'https://pubmed.ncbi.nlm.nih.gov/17414804/' },
  11: { t: 'Billat VL et al. (2000). Intermittent runs at the velocity associated with maximal oxygen uptake enables subjects to remain at maximal oxygen uptake for a longer time than intense but submaximal runs. Eur J Appl Physiol 81:188–196. (Runners.)', u: 'https://pubmed.ncbi.nlm.nih.gov/10638376/' },
  12: { t: 'Bossi AH, Mesquida C, Passfield L, Rønnestad BR, Hopker JG (2020). Optimizing interval training through power-output variation within the work intervals. Int J Sports Physiol Perform 15(7):982–989.', u: 'https://doi.org/10.1123/ijspp.2019-0260' },
  13: { t: 'Buchheit M, Laursen PB (2013). High-intensity interval training, solutions to the programming puzzle. Part II: anaerobic energy, neuromuscular load and practical applications. Sports Med 43(10):927–954.', u: 'https://pubmed.ncbi.nlm.nih.gov/23832851/' },
  14: { t: 'Bosquet L, Montpetit J, Arvisais D, Mujika I (2007). Effects of tapering on performance: a meta-analysis. Med Sci Sports Exerc 39(8):1358–1365.', u: 'https://pubmed.ncbi.nlm.nih.gov/17762369/' },
  15: { t: 'Mujika I (2010). Intense training: the key to optimal performance before and during the taper. Scand J Med Sci Sports 20(Suppl 2):24–31.', u: 'https://doi.org/10.1111/j.1600-0838.2010.01189.x' },
  16: { t: 'Maunder E, Seiler S, Mildenhall MJ, Kilding AE, Plews DJ (2021). The importance of “durability” in the physiological profiling of endurance athletes. Sports Med 51(8):1619–1628.', u: 'https://pubmed.ncbi.nlm.nih.gov/33886100/' },
  17: { t: 'Granata C, Jamnick NA, Bishop DJ (2018). Training-induced changes in mitochondrial content and respiratory function in human skeletal muscle. Sports Med 48(8):1809–1828.', u: 'https://doi.org/10.1007/s40279-018-0936-y' },
  18: { t: 'Tschakert G, Hofmann P (2013). High-intensity intermittent exercise: methodological and physiological aspects. Int J Sports Physiol Perform 8(6):600–610.', u: 'https://pubmed.ncbi.nlm.nih.gov/23799827/' },
  19: { t: 'Seiler S (2010). What is best practice for training intensity and duration distribution in endurance athletes? Int J Sports Physiol Perform 5(3):276–291.', u: 'https://doi.org/10.1123/ijspp.5.3.276' },
  20: { t: 'Stöggl T, Sperlich B (2014). Polarized training has greater impact on key endurance variables than threshold, high intensity, or high volume training. Front Physiol 5:33. (Runners, cyclists, triathletes and skiers.)', u: 'https://doi.org/10.3389/fphys.2014.00033' },
  21: { t: 'Stanley J, Peake JM, Buchheit M (2013). Cardiac parasympathetic reactivation following exercise: implications for training prescription. Sports Med 43(12):1259–1277.', u: 'https://doi.org/10.1007/s40279-013-0083-4' },
  22: { t: 'Seiler S, Haugen O, Kuffel E (2007). Autonomic recovery after exercise in trained athletes: intensity and duration effects. Med Sci Sports Exerc 39(8):1366–1373.', u: 'https://doi.org/10.1249/mss.0b013e318060f17d' },
  23: { t: 'Kristoffersen M, Gundersen H, Leirdal S, Iversen VV (2014). Low cadence interval training at moderate intensity does not improve cycling performance in highly trained veteran cyclists. Front Physiol 5:34.', u: 'https://doi.org/10.3389/fphys.2014.00034' },
};

/** The [n] references in a text, in order of first use. */
export const citedIn = (text) => [...new Set([...String(text).matchAll(/\[(\d+)\]/g)].map((m) => Number(m[1])))];
