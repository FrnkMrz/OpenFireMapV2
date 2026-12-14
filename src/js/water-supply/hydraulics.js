/**
 * Deterministische Feuerwehr-Hydraulik-Engine für lange Schlauchleitungen
 * (Wasserförderung über lange Wegstrecken).
 *
 * Rechengrundlage: Richtwerte der deutschen Feuerwehrausbildung (FwDV / Staatliche Feuerwehrschulen Bayern)
 * für B-Druckschläuche (75 mm, 20 m). Alle Zahlen sind reproduzierbar und unit-getestet.
 */

/** Standard-Hydraulikparameter für B-Schlauchleitungen. */
export const DEFAULT_HYDRAULICS = Object.freeze({
  /** Gesamtförderstrom am Ziel in Litern pro Minute. */
  flowLpm: 800,
  /** Anzahl paralleler B-Leitungen (1 = Einfach-B, 2 = Doppel-B). */
  lines: 1,
  /** Nennlänge eines B-Schlauchs in Metern. */
  hoseLengthM: 20,
  /** Reservezuschlag für Kurven/Gelände (0.10 = +10 %). */
  reserveFactor: 0.1,
  /** Pumpenausgangsdruck (FPN / TS) in bar. */
  pumpOutBar: 8.0,
  /** Mindesteingangsdruck an Verstärkerpumpen in bar (Kavitationsschutz). */
  minInletBar: 1.5,
  /** Gewünschter Übergabedruck am Ziel (Verteiler / Einsatzstelle) in bar. */
  targetEndBar: 5.0,
  /** Warnschwelle für Überdruck im Gefälle in bar (B-Prüfdruck 16 bar). */
  maxPressureBar: 12.0,
  /** Geodätischer Druckverlust pro Meter Höhenunterschied (0,1 bar/m). */
  barPerMeterElevation: 0.1
});

/**
 * Reibungskoeffizient für B-Schlauch (75 mm):
 * k_B = 0.01875 bar / 100 m bei (q / 100)^2 → ergibt 0,30 bar @ 400 l/min, 1,20 bar @ 800 l/min, 2,70 bar @ 1.200 l/min.
 */
const B_HOSE_FRICTION_K = 0.01875;

const round = (value, decimals = 2) => {
  const f = 10 ** decimals;
  return Math.round(value * f) / f;
};

/**
 * Berechnet den Reibungsverlust eines B-Schlauchs (75 mm) in bar pro 100 m
 * für einen gegebenen Durchfluss pro Leitung.
 *
 * @param {number} flowPerLineLpm - Durchfluss in einer einzelnen B-Leitung (l/min)
 * @returns {number} Druckverlust in bar je 100 m
 */
export function frictionLossPer100mBar(flowPerLineLpm) {
  if (!Number.isFinite(flowPerLineLpm) || flowPerLineLpm < 0) {
    throw new Error(`Ungültiger Förderstrom flowPerLineLpm: ${flowPerLineLpm}`);
  }
  return B_HOSE_FRICTION_K * (flowPerLineLpm / 100) ** 2;
}

/**
 * Prüft, ob von Startindex `fromIdx` (mit `pumpOutBar`) der Zielindex `toIdx`
 * erreicht werden kann, ohne unterwegs unter `minInletBar` zu fallen und bei `toIdx`
 * mindestens `requiredEndBar` zu liefern.
 */
function canReachIndexWithPressure(samples, fromIdx, toIdx, requiredEndBar, frictionPer100m, cfg) {
  if (fromIdx < 0 || toIdx <= fromIdx || toIdx >= samples.length) return false;
  let p = cfg.pumpOutBar;
  for (let i = fromIdx + 1; i <= toIdx; i++) {
    const ds = samples[i].distanceM - samples[i - 1].distanceM;
    const dh = samples[i].elevationM - samples[i - 1].elevationM;
    p = p - frictionPer100m * (ds / 100) - cfg.barPerMeterElevation * dh;
    if (i < toIdx && p < cfg.minInletBar) return false;
  }
  return p >= requiredEndBar;
}

/**
 * Prüft, ob von Startindex `startIdx` mit `pumpOutBar` das Ziel `samples.length - 1`
 * erreicht werden kann, ohne unterwegs unter `minInletBar` zu fallen und am Ende
 * mindestens `targetEndBar` zu liefern.
 */
function canReachEndWithTargetPressure(samples, startIdx, frictionPer100m, cfg) {
  return canReachIndexWithPressure(samples, startIdx, samples.length - 1, cfg.targetEndBar, frictionPer100m, cfg);
}

/**
 * Berechnet für jede Verstärkerpumpe den hydraulisch zulässigen Verschiebebereich
 * `[minIndex .. maxIndex]`, innerhalb dessen die Vorgängerpumpe >= minInletBar liefert
 * und die nächste Pumpe (>= minInletBar) bzw. das Ziel (>= targetEndBar) erreicht wird.
 */
function attachPumpMovableRanges(pumps, samples, frictionPer100m, cfg, pinnedIndices) {
  const lastSampleIdx = samples.length - 1;
  for (let k = 1; k < pumps.length; k++) {
    const pump = pumps[k];
    const prevIdx = pumps[k - 1].index;
    const isLast = k === pumps.length - 1;
    const nextIdx = isLast ? lastSampleIdx : pumps[k + 1].index;
    const requiredAtNext = isLast ? cfg.targetEndBar : cfg.minInletBar;

    const validIndices = [];
    for (let c = prevIdx + 1; c < nextIdx; c++) {
      const okFromPrev = canReachIndexWithPressure(samples, prevIdx, c, cfg.minInletBar, frictionPer100m, cfg);
      if (!okFromPrev) break; // weiter hinten sinkt der Druck ab prevIdx nur weiter oder bleibt unzulässig
      const okToNext = canReachIndexWithPressure(samples, c, nextIdx, requiredAtNext, frictionPer100m, cfg);
      if (okToNext) {
        validIndices.push(c);
      }
    }

    if (!validIndices.includes(pump.index)) {
      validIndices.push(pump.index);
      validIndices.sort((a, b) => a - b);
    }

    const minIndex = validIndices[0];
    const maxIndex = validIndices[validIndices.length - 1];

    pump.validIndices = validIndices;
    pump.minIndex = minIndex;
    pump.maxIndex = maxIndex;
    pump.minDistanceM = round(samples[minIndex].distanceM, 0);
    pump.maxDistanceM = round(samples[maxIndex].distanceM, 0);
    pump.pinned = pinnedIndices.has(pump.index);
  }
}

/**
 * Führt eine schrittweise Drucksimulation entlang eines Höhenprofils durch
 * und berechnet Schlauchbedarf, Verstärkerpumpen-Standorte und Warnungen.
 *
 * @param {Array<{ lat: number, lon: number, distanceM: number, elevationM: number }>} samples
 *   Entlang der Strecke gesampelte Punkte (aufsteigend nach `distanceM`, Start bei 0).
 * @param {Partial<typeof DEFAULT_HYDRAULICS>} [options]
 * @returns {{
 *   assumptions: typeof DEFAULT_HYDRAULICS,
 *   stats: object,
 *   pumps: Array<object>,
 *   warnings: Array<{ type: string, distanceM?: number, message: string }>,
 *   profile: Array<{ distanceM: number, lat: number, lon: number, elevationM: number, pressureBar: number, pumpLabel: string | null }>
 * }}
 */
export function calculateWaterSupply(samples, options = {}) {
  if (!Array.isArray(samples) || samples.length < 2) {
    throw new Error('calculateWaterSupply benötigt mindestens 2 Profilpunkte.');
  }

  const cfg = { ...DEFAULT_HYDRAULICS, ...options };
  if (!Number.isFinite(cfg.flowLpm) || cfg.flowLpm <= 0) {
    throw new Error(`Ungültiger Förderstrom flowLpm: ${cfg.flowLpm}`);
  }
  if (!Number.isInteger(cfg.lines) || cfg.lines < 1 || cfg.lines > 4) {
    throw new Error(`Ungültige Leitungsanzahl lines: ${cfg.lines} (erlaubt: 1–4)`);
  }
  if (cfg.pumpOutBar <= cfg.minInletBar) {
    throw new Error('pumpOutBar muss größer als minInletBar sein.');
  }

  for (let i = 0; i < samples.length; i++) {
    const s = samples[i];
    if (!Number.isFinite(s.distanceM) || !Number.isFinite(s.elevationM)) {
      throw new Error(`Ungültiger Profilpunkt an Index ${i}.`);
    }
    if (i > 0 && s.distanceM < samples[i - 1].distanceM) {
      throw new Error(`Profilpunkte müssen nach distanceM aufsteigend sortiert sein (Index ${i}).`);
    }
  }

  const flowPerLineLpm = cfg.flowLpm / cfg.lines;
  const frictionPer100m = frictionLossPer100mBar(flowPerLineLpm);
  const warnings = [];
  const boosterIndices = new Set();
  const pinnedIndices = new Set();

  // Optionale manuell verschobene Pumpenpositionen: { 2: sampleIdx, 3: sampleIdx, ... } (Key = Pumpennummer ab 2)
  const rawPinned = options.pinnedBoosterIndices && typeof options.pinnedBoosterIndices === 'object'
    ? options.pinnedBoosterIndices
    : {};
  const getPinnedTargetForNextPump = () => {
    const nextPumpNum = boosterIndices.size + 2; // P2 = 2, P3 = 3, ...
    const raw = rawPinned[nextPumpNum] ?? rawPinned[`P${nextPumpNum}`];
    if (!Number.isInteger(raw)) return null;
    if (raw <= 0 || raw >= samples.length - 1) return null;
    return raw;
  };

  // Pass 1: Vorwärts-Simulation – respektiert manuell gesetzte Pumpen im zulässigen Druckbereich
  // und setzt Verstärkerpumpen immer dann, wenn der Druck unter minInletBar fallen würde.
  let pressure = cfg.pumpOutBar;
  let lastPumpIdx = 0;
  for (let i = 1; i < samples.length; i++) {
    const ds = samples[i].distanceM - samples[i - 1].distanceM;
    const dh = samples[i].elevationM - samples[i - 1].elevationM;
    const nextPressure = pressure - frictionPer100m * (ds / 100) - cfg.barPerMeterElevation * dh;

    const pinnedTarget = getPinnedTargetForNextPump();
    if (pinnedTarget !== null && i === pinnedTarget && i > lastPumpIdx && nextPressure >= cfg.minInletBar) {
      boosterIndices.add(i);
      pinnedIndices.add(i);
      lastPumpIdx = i;
      pressure = cfg.pumpOutBar;
      continue;
    }

    if (nextPressure < cfg.minInletBar) {
      if (i - 1 > lastPumpIdx) {
        boosterIndices.add(i - 1);
        if (pinnedTarget !== null && pinnedTarget >= i - 1) {
          pinnedIndices.add(i - 1);
        }
        lastPumpIdx = i - 1;
        pressure = cfg.pumpOutBar - frictionPer100m * (ds / 100) - cfg.barPerMeterElevation * dh;
        if (pressure < cfg.minInletBar) {
          warnings.push({
            type: 'steep_segment',
            distanceM: round(samples[i].distanceM, 0),
            message: `Extrem steiler Abschnitt bei ${Math.round(samples[i].distanceM)} m: Druck fällt innerhalb eines Segments unter ${cfg.minInletBar} bar.`
          });
        } else {
          // Falls direkt nach der automatischen Vorgängerpumpe bei Index i die nächste Pumpe gepinnt ist,
          // diesen Pin sofort prüfen, bevor die Schleife zu i + 1 weiterläuft.
          const nextPinned = getPinnedTargetForNextPump();
          if (nextPinned !== null && i === nextPinned && i > lastPumpIdx) {
            boosterIndices.add(i);
            pinnedIndices.add(i);
            lastPumpIdx = i;
            pressure = cfg.pumpOutBar;
          }
        }
      } else {
        pressure = nextPressure;
        warnings.push({
          type: 'steep_segment',
          distanceM: round(samples[i].distanceM, 0),
          message: `Extrem steiler Abschnitt bei ${Math.round(samples[i].distanceM)} m: selbst direkt nach einer Pumpe fällt der Druck unter ${cfg.minInletBar} bar.`
        });
      }
    } else {
      pressure = nextPressure;
    }
  }

  // Pass 2: Zieldruck-Prüfung – falls am Ziel < targetEndBar anliegt, eine abschließende Verstärkerpumpe
  // möglichst symmetrisch in der Mitte des letzten Abschnitts (zwischen letzter Pumpe und Ziel) einplanen,
  // solange der Eingangsdruck überall >= minInletBar bleibt und am Ziel >= targetEndBar ankommt.
  // Liegt diese neue Pumpe trotzdem zu dicht an der vorherigen Verstärkerpumpe (< 100 m), balancieren wir
  // den letzten Abschnitt zwischen der vorletzten Pumpe und dem neuen End-Booster gleichmäßig aus.
  let endPressureBoosterIdx = null;
  if (pressure < cfg.targetEndBar) {
    const midDistM = (samples[lastPumpIdx].distanceM + samples[samples.length - 1].distanceM) / 2;
    let bestEndBooster = null;
    let bestMidDelta = Infinity;
    let pFromLast = cfg.pumpOutBar;
    for (let candidate = lastPumpIdx + 1; candidate < samples.length - 1; candidate++) {
      const ds = samples[candidate].distanceM - samples[candidate - 1].distanceM;
      const dh = samples[candidate].elevationM - samples[candidate - 1].elevationM;
      pFromLast = pFromLast - frictionPer100m * (ds / 100) - cfg.barPerMeterElevation * dh;
      if (pFromLast < cfg.minInletBar) break;
      if (canReachEndWithTargetPressure(samples, candidate, frictionPer100m, cfg)) {
        const midDelta = Math.abs(samples[candidate].distanceM - midDistM);
        if (midDelta < bestMidDelta) {
          bestMidDelta = midDelta;
          bestEndBooster = candidate;
        }
      }
    }
    if (bestEndBooster !== null) {
      endPressureBoosterIdx = bestEndBooster;
      const distGapM = samples[bestEndBooster].distanceM - samples[lastPumpIdx].distanceM;
      const minSpacingM = Math.max(100, cfg.hoseLengthM * 5);
      if (lastPumpIdx > 0 && distGapM < minSpacingM && !pinnedIndices.has(lastPumpIdx)) {
        const sortedPrev = [...boosterIndices].sort((a, b) => a - b);
        const prevAnchorIdx = sortedPrev.length >= 2 ? sortedPrev[sortedPrev.length - 2] : 0;
        const midIdx = Math.floor((prevAnchorIdx + bestEndBooster) / 2);

        // Prüfen, ob das Aufteilen auf prevAnchor → midIdx → bestEndBooster überall >= minInletBar bleibt
        const okFirstHalf = (() => {
          let p = cfg.pumpOutBar;
          for (let k = prevAnchorIdx + 1; k <= midIdx; k++) {
            const ds = samples[k].distanceM - samples[k - 1].distanceM;
            const dh = samples[k].elevationM - samples[k - 1].elevationM;
            p = p - frictionPer100m * (ds / 100) - cfg.barPerMeterElevation * dh;
            if (p < cfg.minInletBar) return false;
          }
          return true;
        })();
        const okSecondHalf = (() => {
          let p = cfg.pumpOutBar;
          for (let k = midIdx + 1; k <= bestEndBooster; k++) {
            const ds = samples[k].distanceM - samples[k - 1].distanceM;
            const dh = samples[k].elevationM - samples[k - 1].elevationM;
            p = p - frictionPer100m * (ds / 100) - cfg.barPerMeterElevation * dh;
            if (p < cfg.minInletBar) return false;
          }
          return true;
        })();

        if (midIdx > prevAnchorIdx && midIdx < bestEndBooster && okFirstHalf && okSecondHalf) {
          boosterIndices.delete(lastPumpIdx);
          boosterIndices.add(midIdx);
        }
      }
      boosterIndices.add(bestEndBooster);
    } else {
      warnings.push({
        type: 'low_target_pressure',
        distanceM: round(samples[samples.length - 1].distanceM, 0),
        message: `Am Ziel wird der gewünschte Zieldruck von ${cfg.targetEndBar} bar nicht ganz erreicht (Endabschnitt sehr steil oder zu kurz für weitere Verstärkerpumpe).`
      });
    }
  }

  // Pass 3: Exakte finale Simulation mit den feststehenden Pumpen-Positionen für Profil, Stats und Überdruck-Checks.
  const pumps = [];
  const profile = [];
  let currentPressure = cfg.pumpOutBar;
  let maxPressureBar = cfg.pumpOutBar;
  let maxPressureAtM = 0;
  let overpressureWarned = false;
  let prevPumpDistM = 0;

  pumps.push({
    index: 0,
    role: 'source',
    label: 'P1',
    distanceM: round(samples[0].distanceM, 0),
    hosesFromStart: 0,
    hosesFromPrevious: 0,
    lat: samples[0].lat,
    lon: samples[0].lon,
    elevationM: round(samples[0].elevationM, 0),
    inletBar: null,
    outletBar: round(cfg.pumpOutBar, 1),
    reason: 'Wasserentnahmestelle'
  });

  profile.push({
    distanceM: round(samples[0].distanceM, 1),
    lat: samples[0].lat,
    lon: samples[0].lon,
    elevationM: round(samples[0].elevationM, 0),
    pressureBar: round(cfg.pumpOutBar, 2),
    pumpLabel: 'P1'
  });

  let totalAscentM = 0;
  let totalDescentM = 0;
  let maxElevationM = samples[0].elevationM;
  let maxElevationAtM = samples[0].distanceM;
  let minElevationM = samples[0].elevationM;
  let minElevationAtM = samples[0].distanceM;

  for (let i = 1; i < samples.length; i++) {
    const prev = samples[i - 1];
    const curr = samples[i];
    const ds = curr.distanceM - prev.distanceM;
    const dh = curr.elevationM - prev.elevationM;

    if (dh > 0) totalAscentM += dh;
    else totalDescentM += Math.abs(dh);

    if (curr.elevationM > maxElevationM) {
      maxElevationM = curr.elevationM;
      maxElevationAtM = curr.distanceM;
    }
    if (curr.elevationM < minElevationM) {
      minElevationM = curr.elevationM;
      minElevationAtM = curr.distanceM;
    }

    currentPressure = currentPressure - frictionPer100m * (ds / 100) - cfg.barPerMeterElevation * dh;

    if (currentPressure > maxPressureBar) {
      maxPressureBar = currentPressure;
      maxPressureAtM = curr.distanceM;
    }
    if (currentPressure > cfg.maxPressureBar && !overpressureWarned) {
      overpressureWarned = true;
      warnings.push({
        type: 'overpressure',
        distanceM: round(curr.distanceM, 0),
        message: `Gefälle-Abschnitt bei ${Math.round(curr.distanceM)} m: Druck steigt auf ca. ${round(currentPressure, 1)} bar (über ${cfg.maxPressureBar} bar). Druckbegrenzungsventil / offenen Übergang prüfen.`
      });
    }

    let pumpLabel = null;
    if (boosterIndices.has(i)) {
      const pumpNumber = pumps.length + 1;
      pumpLabel = `P${pumpNumber}`;
      const inletBar = currentPressure;
      const segDist = curr.distanceM - prevPumpDistM;
      pumps.push({
        index: i,
        role: 'booster',
        label: pumpLabel,
        distanceM: round(curr.distanceM, 0),
        hosesFromStart: Math.ceil(curr.distanceM / cfg.hoseLengthM) * cfg.lines,
        hosesFromPrevious: Math.ceil(segDist / cfg.hoseLengthM) * cfg.lines,
        lat: curr.lat,
        lon: curr.lon,
        elevationM: round(curr.elevationM, 0),
        inletBar: round(inletBar, 1),
        outletBar: round(cfg.pumpOutBar, 1),
        reason: i === endPressureBoosterIdx ? 'Zieldruck am Ende sicherstellen' : 'Verstärkerpumpe (Druckverlust ausgleichen)'
      });
      prevPumpDistM = curr.distanceM;
      currentPressure = cfg.pumpOutBar;
    }

    profile.push({
      distanceM: round(curr.distanceM, 1),
      lat: curr.lat,
      lon: curr.lon,
      elevationM: round(curr.elevationM, 1),
      pressureBar: round(currentPressure, 2),
      pumpLabel
    });
  }

  const totalDistanceM = samples[samples.length - 1].distanceM;
  const hosesPerLine = Math.ceil(totalDistanceM / cfg.hoseLengthM);
  const hosesExact = hosesPerLine * cfg.lines;
  const hosesWithReserve = Math.ceil(hosesPerLine * (1 + cfg.reserveFactor)) * cfg.lines;

  if (cfg.lines === 1 && flowPerLineLpm >= 1000) {
    warnings.push({
      type: 'double_b_recommended',
      message: `Bei ${cfg.flowLpm} l/min ist der Reibungsverlust einer einzelnen B-Leitung sehr hoch (${round(frictionPer100m, 2)} bar/100 m). Doppel-B-Leitung empfohlen.`
    });
  }

  attachPumpMovableRanges(pumps, samples, frictionPer100m, cfg, pinnedIndices);

  return {
    assumptions: cfg,
    stats: {
      totalDistanceM: round(totalDistanceM, 0),
      startElevationM: round(samples[0].elevationM, 0),
      endElevationM: round(samples[samples.length - 1].elevationM, 0),
      netElevationChangeM: round(samples[samples.length - 1].elevationM - samples[0].elevationM, 0),
      totalAscentM: round(totalAscentM, 0),
      totalDescentM: round(totalDescentM, 0),
      maxElevationM: round(maxElevationM, 0),
      maxElevationAtM: round(maxElevationAtM, 0),
      minElevationM: round(minElevationM, 0),
      minElevationAtM: round(minElevationAtM, 0),
      hosesExact,
      hosesWithReserve,
      flowLpm: cfg.flowLpm,
      flowPerLineLpm: round(flowPerLineLpm, 0),
      lines: cfg.lines,
      frictionPer100mBar: round(frictionPer100m, 2),
      endPressureBar: round(currentPressure, 1),
      maxPressureBar: round(maxPressureBar, 1),
      maxPressureAtM: round(maxPressureAtM, 0),
      pumpCount: pumps.length,
      boosterCount: pumps.length - 1
    },
    pumps,
    warnings,
    profile
  };
}
