window.RIDNextSpinEngine = (() => {
  // Zero is retained in the uploaded sequence only so it can act as a boundary.
  // It is never used as a starting number, predicted number, or tested outcome.
  const ALL_ROULETTE_NUMBERS = Array.from({ length: 37 }, (_, i) => i);
  const PLAYABLE_NUMBERS = Array.from({ length: 36 }, (_, i) => i + 1);

  function emptyMatrix() {
    return Array.from({ length: 37 }, () => Array(37).fill(0));
  }

  function normalizeRecords(spinsOrRecords) {
    return (spinsOrRecords || [])
      .map((item, index) => {
        if (typeof item === 'object' && item !== null && 'number' in item) {
          return { number: Number(item.number), time: item.time ? new Date(item.time) : null, order: Number(item.order ?? index) };
        }
        return { number: Number(item), time: null, order: index };
      })
      .filter(item => Number.isInteger(item.number) && item.number >= 0 && item.number <= 36)
      .map(item => ({ ...item, time: item.time instanceof Date && !Number.isNaN(item.time.getTime()) ? item.time : null }));
  }

  function validateSpins(spins) {
    return normalizeRecords(spins).map(item => item.number);
  }

  function validatePlayableNumbers(numbers) {
    return validateSpins(numbers).filter(n => n !== 0);
  }

  function buildRankings(matrix) {
    const sourceAppearances = Array(37).fill(0);
    const rankings = Array.from({ length: 37 }, () => []);

    PLAYABLE_NUMBERS.forEach(current => {
      const total = PLAYABLE_NUMBERS.reduce((sum, next) => sum + Number(matrix[current][next] || 0), 0);
      sourceAppearances[current] = total;
      rankings[current] = PLAYABLE_NUMBERS
        .map(number => ({
          number,
          count: Number(matrix[current][number] || 0),
          rate: total ? (Number(matrix[current][number] || 0) / total) * 100 : 0
        }))
        .sort((a, b) => b.count - a.count || a.number - b.number);
    });

    return { sourceAppearances, rankings };
  }

  function buildMemory(spinsOrRecords, metadata = {}) {
    const validRecords = normalizeRecords(spinsOrRecords);
    const valid = validRecords.map(item => item.number);
    if (valid.length < 2) throw new Error("Historical data needs at least two valid spins.");

    const matrix = emptyMatrix();
    const numberAppearances = Array(37).fill(0);
    let excludedZeroTransitions = 0;

    valid.forEach(number => { numberAppearances[number] += 1; });

    for (let i = 0; i < valid.length - 1; i += 1) {
      const current = valid[i];
      const next = valid[i + 1];
      if (current === 0 || next === 0) {
        excludedZeroTransitions += 1;
        continue;
      }
      matrix[current][next] += 1;
    }

    const { sourceAppearances, rankings } = buildRankings(matrix);
    const transitionCount = sourceAppearances.reduce((sum, value) => sum + value, 0);

    return {
      schemaVersion: 2,
      zeroExcluded: true,
      createdAt: new Date().toISOString(),
      sourceFile: metadata.sourceFile || "Historical data",
      spinCount: valid.length,
      nonZeroSpinCount: valid.length - numberAppearances[0],
      zeroSpinCount: numberAppearances[0],
      rawTransitionCount: Math.max(0, valid.length - 1),
      transitionCount,
      excludedZeroTransitions,
      matrix,
      rankings,
      sourceAppearances,
      numberAppearances,
      importReport: metadata.importReport || null
    };
  }

  function hydrateMemory(raw) {
    if (!raw || !Array.isArray(raw.matrix) || raw.matrix.length !== 37) {
      throw new Error("This is not a valid RID memory file.");
    }

    const matrix = emptyMatrix();
    PLAYABLE_NUMBERS.forEach(current => {
      PLAYABLE_NUMBERS.forEach(next => {
        matrix[current][next] = Number(raw.matrix?.[current]?.[next] || 0);
      });
    });

    const { sourceAppearances, rankings } = buildRankings(matrix);
    const transitionCount = sourceAppearances.reduce((sum, value) => sum + value, 0);
    const numberAppearances = Array.from({ length: 37 }, (_, n) => Number(raw.numberAppearances?.[n] || 0));
    const spinCount = Number(raw.spinCount || numberAppearances.reduce((sum, value) => sum + value, 0));
    const zeroSpinCount = Number(raw.zeroSpinCount ?? numberAppearances[0] ?? 0);
    const rawTransitionCount = Number(raw.rawTransitionCount ?? Math.max(0, spinCount - 1));

    return {
      ...raw,
      schemaVersion: 2,
      zeroExcluded: true,
      spinCount,
      nonZeroSpinCount: Number(raw.nonZeroSpinCount ?? Math.max(0, spinCount - zeroSpinCount)),
      zeroSpinCount,
      rawTransitionCount,
      transitionCount,
      excludedZeroTransitions: Math.max(0, rawTransitionCount - transitionCount),
      matrix,
      rankings,
      sourceAppearances,
      numberAppearances
    };
  }

  function rankMaps(memory) {
    return Array.from({ length: 37 }, (_, current) => {
      const map = Array(37).fill(0);
      (memory.rankings[current] || []).forEach((entry, index) => { map[entry.number] = index + 1; });
      return map;
    });
  }

  function makeTransitions(spinsOrRecords, previousSpin = null) {
    const validRecords = normalizeRecords(spinsOrRecords);
    const transitions = [];
    let excludedZeroTransitions = 0;
    let rawTransitionCount = Math.max(0, validRecords.length - 1);

    const hasPrevious = Number.isInteger(previousSpin) && previousSpin >= 1 && previousSpin <= 36 && validRecords.length;
    if (hasPrevious) {
      rawTransitionCount += 1;
      if (validRecords[0].number === 0) {
        excludedZeroTransitions += 1;
      } else {
        const t = validRecords[0].time;
        transitions.push({
          index: transitions.length + 1,
          current: previousSpin,
          next: validRecords[0].number,
          boundary: true,
          time: t,
          hour: t ? t.getHours() : null,
          hourLabel: t ? `${String(t.getHours()).padStart(2, '0')}:00` : 'Unknown'
        });
      }
    }

    for (let i = 0; i < validRecords.length - 1; i += 1) {
      const currentRecord = validRecords[i];
      const nextRecord = validRecords[i + 1];
      const current = currentRecord.number;
      const next = nextRecord.number;
      if (current === 0 || next === 0) {
        excludedZeroTransitions += 1;
        continue;
      }
      const t = currentRecord.time || nextRecord.time || null;
      transitions.push({
        index: transitions.length + 1,
        current,
        next,
        boundary: false,
        time: t,
        hour: t ? t.getHours() : null,
        hourLabel: t ? `${String(t.getHours()).padStart(2, '0')}:00` : 'Unknown'
      });
    }

    return {
      spins: validRecords.map(item => item.number),
      records: validRecords,
      transitions,
      rawTransitionCount,
      excludedZeroTransitions,
      zeroSpinCount: validRecords.filter(item => item.number === 0).length
    };
  }

  function summarize(outcomes) {
    let passed = 0;
    let longestPass = 0;
    let longestFail = 0;
    let currentPass = 0;
    let currentFail = 0;
    let endingType = "—";
    let endingLength = 0;

    outcomes.forEach(item => {
      if (item.passed) {
        passed += 1;
        currentPass += 1;
        currentFail = 0;
        longestPass = Math.max(longestPass, currentPass);
        endingType = "Pass";
        endingLength = currentPass;
      } else {
        currentFail += 1;
        currentPass = 0;
        longestFail = Math.max(longestFail, currentFail);
        endingType = "Fail";
        endingLength = currentFail;
      }
    });

    const total = outcomes.length;
    return {
      total,
      passed,
      failed: total - passed,
      passRate: total ? (passed / total) * 100 : 0,
      longestPass,
      longestFail,
      endingType,
      endingLength
    };
  }

  function analyze(memory, spinsOrRecords, mode, manualNumbers = [], previousSpin = null) {
    if (!memory) throw new Error("Historical memory is not loaded.");
    const prepared = makeTransitions(spinsOrRecords, previousSpin);
    const maps = rankMaps(memory);
    const manualSet = new Set(validatePlayableNumbers(manualNumbers));
    const topN = mode === "top8" ? 8 : mode === "top16" ? 16 : mode === "top21" ? 21 : null;

    const outcomes = prepared.transitions.map(transition => {
      const historicalRank = maps[transition.current][transition.next];
      const rankingEntry = memory.rankings[transition.current].find(x => x.number === transition.next);
      const predicted = topN
        ? memory.rankings[transition.current].slice(0, topN).map(x => x.number)
        : [...manualSet].sort((a, b) => a - b);
      const passed = topN ? historicalRank > 0 && historicalRank <= topN : manualSet.has(transition.next);
      return {
        ...transition,
        passed,
        historicalRank,
        historicalCount: rankingEntry ? rankingEntry.count : 0,
        historicalRate: rankingEntry ? rankingEntry.rate : 0,
        predicted
      };
    });

    const byStartingNumber = PLAYABLE_NUMBERS.map(number => {
      const items = outcomes.filter(x => x.current === number);
      const summary = summarize(items);
      return { number, ...summary };
    }).filter(x => x.total > 0);

    return {
      mode,
      topN,
      spins: prepared.spins.length,
      nonZeroSpins: prepared.spins.length - prepared.zeroSpinCount,
      zeroSpinCount: prepared.zeroSpinCount,
      rawTransitionCount: prepared.rawTransitionCount,
      excludedZeroTransitions: prepared.excludedZeroTransitions,
      transitions: outcomes,
      summary: summarize(outcomes),
      byStartingNumber
    };
  }

  function analyzeAll(memory, spinsOrRecords, manualNumbers = [], previousSpin = null) {
    return {
      top8: analyze(memory, spinsOrRecords, "top8", manualNumbers, previousSpin),
      top16: analyze(memory, spinsOrRecords, "top16", manualNumbers, previousSpin),
      top21: analyze(memory, spinsOrRecords, "top21", manualNumbers, previousSpin),
      manual: analyze(memory, spinsOrRecords, "manual", manualNumbers, previousSpin)
    };
  }

  return { buildMemory, hydrateMemory, analyze, analyzeAll, validateSpins, validatePlayableNumbers, normalizeRecords };
})();
