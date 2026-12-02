(function (factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./core.js'));
  else globalThis.WordWorkbenchSyncCore = factory(globalThis.WordWorkbenchCore);
})(function (Core) {
  'use strict';
  // Pure journal format. No clock, randomness, filesystem, or network dependencies.
  const own = (v, k) => Object.prototype.hasOwnProperty.call(v, k);
  const forbidden = new Set(['__proto__', 'constructor', 'prototype']);
  const keyed = new Set(['entries', 'materials', 'events', 'legacyEvents', 'refinements']);
  const object = v => v !== null && typeof v === 'object' && !Array.isArray(v);
  function checkJSON(v, seen = new Set()) {
    if (v === null || typeof v === 'string' || typeof v === 'boolean') return;
    if (typeof v === 'number' && Number.isFinite(v)) return;
    if (!v || typeof v !== 'object' || seen.has(v)) throw new Error('Non-JSON or cyclic journal value');
    if (!Array.isArray(v) && Object.getPrototypeOf(v) !== Object.prototype && Object.getPrototypeOf(v) !== null) throw new Error('Non-plain journal object');
    seen.add(v);
    for (const k of Object.keys(v)) {
      if (forbidden.has(k)) throw new Error('Unsafe journal key: ' + k);
      checkJSON(v[k], seen);
    }
    if (Array.isArray(v) && (Object.keys(v).length !== v.length || Object.keys(v).some((k, i) => k !== String(i)))) throw new Error('Sparse or extended journal array');
    seen.delete(v);
  }
  function canonical(v) {
    checkJSON(v);
    const encode = x => Array.isArray(x) ? '[' + x.map(encode).join(',') + ']'
      : object(x) ? '{' + Object.keys(x).sort().map(k => JSON.stringify(k) + ':' + encode(x[k])).join(',') + '}' : JSON.stringify(x);
    return encode(v);
  }
  // Inputs are validated at public entry points. Native JSON copying avoids repeated
  // canonical sorting of the entire historical event array on every replay step.
  const copy = v => JSON.parse(JSON.stringify(v));
  function equal(a, b) {
    if (a === b) return true;
    if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) !== Array.isArray(b)) return false;
    const ak = Object.keys(a), bk = Object.keys(b);
    return ak.length === bk.length && ak.every(k => own(b, k) && equal(a[k], b[k]));
  }
  function id(value, label = 'id') {
    if (typeof value !== 'string' || !value || value.length > 512 || /[\x00-\x1f]/.test(value)) throw new Error('Invalid ' + label);
    return value;
  }
  function stateCheck(state) {
    checkJSON(state); Core.validateState(state);
    for (const k of keyed) if (state[k] !== undefined) {
      if (!Array.isArray(state[k])) throw new Error('Invalid keyed collection: ' + k);
      const ids = new Set();
      for (const row of state[k]) {
        if (!object(row)) throw new Error('Invalid keyed row');
        id(row.id, 'row id'); if (ids.has(row.id)) throw new Error('Duplicate row id'); ids.add(row.id);
      }
    }
    return state;
  }
  function makeSeed(state, seedId) { stateCheck(state); return { format: 1, kind: 'seed', id: id(seedId), state: copy(state) }; }
  const slot = (exists, value) => exists ? { exists: true, value: copy(value) } : { exists: false };
  const segmentEqual = (a, b) => typeof a === typeof b && (typeof a === 'string' ? a === b : a.id === b.id);
  const prefix = (a, b) => a.length <= b.length && a.every((s, i) => segmentEqual(s, b[i]));
  const overlaps = (a, b) => prefix(a, b) || prefix(b, a);
  function differences(before, after) {
    const changes = [];
    function walk(a, b, path, ae = true, be = true) {
      if (ae === be && (!ae || equal(a, b))) return;
      if (path.length === 1 && path[0] === 'revision') return;
      if (path.length === 1 && keyed.has(path[0]) && (!ae || Array.isArray(a)) && (!be || Array.isArray(b))) {
        const aa = new Map((ae ? a : []).map(row => [row.id, row])), bb = new Map((be ? b : []).map(row => [row.id, row]));
        // Explicit removal of a collection is conservative: don't erase concurrent additions.
        if (!be) { changes.push({ path, before: slot(ae, a), after: slot(be, b) }); return; }
        for (const key of [...new Set([...aa.keys(), ...bb.keys()])].sort()) walk(aa.get(key), bb.get(key), [...path, { id: key }], aa.has(key), bb.has(key));
        if (!ae && !b.length) changes.push({ path, before: slot(false), after: slot(true, []) });
        return;
      }
      if (ae && be && object(a) && object(b)) {
        for (const key of [...new Set([...Object.keys(a), ...Object.keys(b)])].sort()) walk(a[key], b[key], [...path, key], own(a, key), own(b, key));
      } else changes.push({ path, before: slot(ae, a), after: slot(be, b) });
    }
    walk(before, after, []); return changes;
  }
  function meta(options) {
    checkJSON(options); id(options.id); id(options.root, 'root');
    if (!Array.isArray(options.parents) || options.parents.some(p => typeof p !== 'string')) throw new Error('Invalid parents');
    for (const p of options.parents) { id(p, 'parent'); if (p === options.id) throw new Error('Self parent'); }
    if (new Set(options.parents).size !== options.parents.length) throw new Error('Duplicate parent');
    if (typeof options.at !== 'string' || !Number.isFinite(Date.parse(options.at))) throw new Error('Invalid operation timestamp');
    return { format: 1, id: options.id, root: options.root, parents: [...options.parents].sort(), at: options.at };
  }
  function reviewAction(event) {
    return { id: event.entryId, mode: event.mode, correct: event.correct, grade: event.grade ?? (event.correct ? 3 : 1), typed: event.typed || '', eventId: event.id, at: event.at };
  }
  function makeOperation(before, after, options) {
    stateCheck(before); stateCheck(after);
    const result = { ...meta(options), kind: 'change', changes: differences(before, after) };
    if (after.events.length === before.events.length + 1 && equal(after.events.slice(0, -1), before.events)) {
      const action = reviewAction(after.events[after.events.length - 1]);
      try {
        if (equal(Core.review(before, action), after)) { result.kind = 'review'; result.action = action; }
      } catch (_) { /* Not a simple review; preserve the exact generic change. */ }
    }
    validateOperation(result); return result;
  }
  function makeResolution(options) {
    const result = { ...meta(options), kind: 'resolve', target: id(options.target, 'target'), choice: options.choice };
    validateOperation(result); return result;
  }
  function exactKeys(value, allowed) { if (Object.keys(value).some(k => !allowed.includes(k))) throw new Error('Unknown journal payload field'); }
  function validateOperation(op) {
    checkJSON(op); if (!object(op) || op.format !== 1) throw new Error('Invalid journal format');
    meta(op);
    const base = ['format', 'kind', 'id', 'root', 'parents', 'at'];
    if (op.kind === 'resolve') {
      exactKeys(op, [...base, 'target', 'choice']); id(op.target, 'target');
      if (!['incoming', 'current'].includes(op.choice) || op.target === op.id) throw new Error('Invalid conflict resolution');
      return;
    }
    if (!['change', 'review'].includes(op.kind) || !Array.isArray(op.changes) || !op.changes.length) throw new Error('Invalid or empty change');
    exactKeys(op, [...base, 'changes', ...(op.kind === 'review' ? ['action'] : [])]);
    for (const c of op.changes) {
      if (!object(c)) throw new Error('Invalid change'); exactKeys(c, ['path', 'before', 'after']);
      if (!Array.isArray(c.path) || !c.path.length || c.path.length > 64 || c.path.some((s, i) => {
        if (typeof s === 'string') return forbidden.has(s) || !s || (i === 0 && s === 'revision');
        return !object(s) || Object.keys(s).length !== 1 || typeof s.id !== 'string' || !s.id || i !== 1 || !keyed.has(c.path[0]);
      })) throw new Error('Invalid change path');
      for (const s of [c.before, c.after]) {
        if (!object(s) || typeof s.exists !== 'boolean' || (s.exists !== own(s, 'value'))) throw new Error('Invalid value slot');
        exactKeys(s, s.exists ? ['exists', 'value'] : ['exists']);
      }
      if (materialMeta(c.path) && c.path[2] === 'version' && c.before.exists && c.after.exists
        && (!Number.isSafeInteger(c.before.value) || !Number.isSafeInteger(c.after.value) || c.after.value <= c.before.value)) throw new Error('Material version must advance');
      if (equal(c.before, c.after)) throw new Error('Redundant change');
    }
    for (let i = 0; i < op.changes.length; i++) for (let j = 0; j < i; j++) if (overlaps(op.changes[i].path, op.changes[j].path)) throw new Error('Overlapping changes');
    if (op.kind === 'review') {
      const a = op.action;
      if (!object(a)) throw new Error('Invalid review action');
      exactKeys(a, ['id', 'mode', 'correct', 'grade', 'typed', 'eventId', 'at']);
      id(a.id); id(a.eventId);
      if (!['recognition', 'spelling'].includes(a.mode) || typeof a.correct !== 'boolean' || ![1, 2, 3, 4].includes(a.grade) || a.correct !== (a.grade !== 1) || typeof a.typed !== 'string' || a.typed.length > 200 || typeof a.at !== 'string' || !Number.isFinite(Date.parse(a.at))) throw new Error('Invalid review action');
    }
  }
  function read(state, path) {
    let value = state;
    for (const s of path) {
      if (typeof s === 'string') { if (!object(value) || !own(value, s)) return slot(false); value = value[s]; }
      else { if (!Array.isArray(value)) return slot(false); const row = value.find(r => r.id === s.id); if (!row) return slot(false); value = row; }
    }
    return slot(true, value);
  }
  function write(state, path, value) {
    let node = state;
    for (let i = 0; i < path.length - 1; i++) {
      const s = path[i];
      if (typeof s === 'string') {
        if (!object(node)) throw new Error('Change parent is absent');
        if (!own(node, s) && typeof path[i + 1] === 'object') node[s] = [];
        if (!own(node, s)) throw new Error('Change parent is absent'); node = node[s];
      } else {
        if (!Array.isArray(node)) throw new Error('Change collection is absent'); node = node.find(row => row.id === s.id);
        if (!node) throw new Error('Change row is absent');
      }
    }
    const last = path[path.length - 1];
    if (typeof last === 'string') { if (!object(node)) throw new Error('Change parent is absent'); if (value.exists) node[last] = copy(value.value); else delete node[last]; }
    else {
      if (!Array.isArray(node)) throw new Error('Change collection is absent'); const index = node.findIndex(row => row.id === last.id);
      if (value.exists) {
        if (!object(value.value) || value.value.id !== last.id) throw new Error('Changed row id mismatch');
        if (index < 0) node.push(copy(value.value)); else node[index] = copy(value.value);
      } else if (index >= 0) node.splice(index, 1);
    }
  }
  function materialMeta(path) { return path.length === 3 && path[0] === 'materials' && object(path[1]) && ['version', 'updatedAt'].includes(path[2]); }
  const semanticChanges = op => (op.changes || []).filter(c => !materialMeta(c.path));
  function applyChanges(state, changes, force, mergeMeta) {
    const next = copy(state);
    for (const c of changes) {
      const current = read(next, c.path);
      if (mergeMeta && materialMeta(c.path) && current.exists && c.after.exists && c.before.exists) {
        if (c.path[2] === 'version') write(next, c.path, slot(true, current.value + Math.max(0, c.after.value - c.before.value)));
        else write(next, c.path, slot(true, Date.parse(current.value) > Date.parse(c.after.value) ? current.value : c.after.value));
      } else {
        if (!force && !equal(current, c.before) && !equal(current, c.after)) throw new Error('Change precondition mismatch');
        write(next, c.path, c.after);
      }
    }
    return stateCheck(next);
  }
  function materialize(seed, operations) {
    checkJSON(seed);
    if (!object(seed) || seed.format !== 1 || seed.kind !== 'seed') throw new Error('Invalid seed');
    exactKeys(seed, ['format', 'kind', 'id', 'state']); id(seed.id); stateCheck(seed.state);
    if (!Array.isArray(operations)) throw new Error('Invalid operations');
    const records = new Map();
    for (const input of operations) {
      validateOperation(input);
      if (input.root !== seed.id || input.id === seed.id) throw new Error('Journal root mismatch');
      if (records.has(input.id) && !equal(records.get(input.id), input)) throw new Error('Immutable operation id collision: ' + input.id);
      records.set(input.id, copy(input));
    }
    const missing = new Map(), children = new Map(), degree = new Map();
    for (const op of records.values()) {
      const gaps = new Set(); let count = 0;
      for (const p of op.parents) if (p !== seed.id) {
        if (!records.has(p)) gaps.add(p);
        else { count++; if (!children.has(p)) children.set(p, []); children.get(p).push(op.id); }
      }
      missing.set(op.id, gaps); degree.set(op.id, count);
    }
    const compare = (a, b) => Date.parse(a.at) - Date.parse(b.at) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
    const ready = [...records.values()].filter(op => !degree.get(op.id)).sort(compare), ordered = []; let visited = 0;
    while (ready.length) {
      const op = ready.shift(); visited++;
      if (!missing.get(op.id).size) ordered.push(op);
      for (const child of children.get(op.id) || []) {
        for (const gap of missing.get(op.id)) missing.get(child).add(gap);
        degree.set(child, degree.get(child) - 1);
        if (!degree.get(child)) { ready.push(records.get(child)); ready.sort(compare); }
      }
    }
    if (visited !== records.size) throw new Error('Journal causal cycle');
    const available = ordered;
    function ancestorSet(op) {
      const set = new Set(), queue = [...op.parents];
      while (queue.length) { const p = queue.pop(); if (p === seed.id || set.has(p) || !records.has(p)) continue; set.add(p); queue.push(...records.get(p).parents); }
      return set;
    }
    function replay(list, verify) {
      let state = copy(seed.state); const applied = [], conflicts = [], writes = [], scored = [], frontier = new Set([seed.id]);
      for (const op of list) {
        const linear = op.parents.length === frontier.size && op.parents.every(p => frontier.has(p));
        let past; const parents = { has: key => { if (!past) past = ancestorSet(op); return past.has(key); } };
        for (const p of op.parents) frontier.delete(p); frontier.add(op.id);
        if (op.kind === 'resolve') {
          const index = conflicts.findIndex(c => c.opId === op.target);
          if (index < 0 || !parents.has(op.target)) { conflicts.push({ opId: op.id, causes: [op.target], paths: [], reason: 'Resolution target is not an observed conflict' }); continue; }
          const conflict = conflicts[index];
          if (!conflict.causes.every(cause => parents.has(cause))) { conflicts.push({ opId: op.id, causes: conflict.causes, paths: conflict.paths, reason: 'Resolution does not observe all conflicting operations' }); continue; }
          const target = records.get(op.target);
          const unobserved = writes.filter(w => !parents.has(w.opId) && semanticChanges(target).some(c => overlaps(w.path, c.path)));
          if (unobserved.length) { conflicts.push({ opId: op.id, causes: [...new Set([op.target, ...unobserved.map(w => w.opId)])], paths: conflict.paths, reason: 'Resolution overlaps an unobserved operation' }); continue; }
          if (op.choice === 'incoming' && target.kind === 'change') {
            const targetPast = ancestorSet(target);
            const unsafe = scored.filter(score => !targetPast.has(score.causeId) && target.changes.some(c => reviewEffectOverlap(c.path, score.action)));
            if (unsafe.length) {
              conflicts.push({ opId: op.id, causes: [...new Set([op.target, ...unsafe.map(score => score.causeId)])], paths: conflict.paths,
                reason: 'Incoming edit would overwrite a concurrent review; keep current or reapply the edit after merging' });
              continue;
            }
          }
          try {
            if (op.choice === 'incoming') {
              if (target.kind === 'resolve') throw new Error('Failed resolution cannot be force-applied; resolve its original edit');
              // Rejected review actions must never overwrite progress with stale snapshots.
              state = target.kind === 'review' ? replayReview(state, target) : applyChanges(state, target.changes, true, true);
              if (target.kind === 'review') scored.push({ causeId: op.id, action: target.action });
              for (const c of semanticChanges(target)) writes.push({ opId: op.id, path: c.path });
            }
            conflicts.splice(index, 1); applied.push(op.id);
          } catch (e) { conflicts.push({ opId: op.id, causes: [op.target], paths: [], reason: e.message }); }
          continue;
        }
        if (verify) {
          const base = linear ? { state, conflicts } : replay(ordered.filter(p => parents.has(p.id)), false);
          if (base.conflicts.length) { conflicts.push({ opId: op.id, causes: base.conflicts.map(c => c.opId), paths: [], reason: 'Unresolved causal parent' }); continue; }
          // Validate the immutable patch against precisely its declared causal past.
          if (op.changes.some(c => !equal(read(base.state, c.path), c.before))) throw new Error('Invalid causal precondition: ' + op.id);
          if (op.kind === 'review') {
            // Validate against only the original word and settings, not the entire
            // accumulated history. Core.review has no dependence on other words.
            const entry = base.state.entries.find(e => e.id === op.action.id);
            if (!entry || base.state.events.some(e => e.id === op.action.eventId)) throw new Error('Invalid causal review target');
            const mini = { schema: 1, revision: 0, settings: copy(base.state.settings), entries: [copy(entry)], events: [], legacyEvents: [], imports: [] };
            const reviewed = Core.review(mini, op.action), original = eventEvidence(op);
            // day is the creator's local calendar day, not the importing device's.
            if (typeof original?.day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(original.day) || !Number.isFinite(Date.parse(original.day)) || Math.abs(Date.parse(original.day) - Date.parse(op.action.at.slice(0, 10))) > 86400000) throw new Error('Invalid historical review day');
            reviewed.events[0].day = original.day;
            if (!equal(differences(mini, reviewed), op.changes)) throw new Error('Review payload does not match action: ' + op.id);
          } else {
            const expected = applyChanges(base.state, op.changes, false, false);
            if (!equal(differences(base.state, expected), op.changes)) throw new Error('Invalid causal patch: ' + op.id);
          }
        }
        const blocked = conflicts.filter(c => parents.has(c.opId));
        if (blocked.length) { conflicts.push({ opId: op.id, causes: blocked.map(c => c.opId), paths: [], reason: 'Unresolved causal parent' }); continue; }
        let bad = op.kind === 'review' ? [] : semanticChanges(op).filter(c => !equal(read(state, c.path), c.before) && !equal(read(state, c.path), c.after));
        // A manual counter correction can coincidentally equal a concurrent score's
        // after-value. Value equality alone would silently coalesce two distinct
        // effects (for example overriding one failed answer while scoring another).
        if (op.kind === 'change' && !linear) {
          for (const c of semanticChanges(op)) if (!bad.includes(c) && scored.some(score => !parents.has(score.causeId) && reviewEffectOverlap(c.path, score.action))) bad.push(c);
        }
        // Reviews commute with other reviews, but not with simultaneous manual progress/event edits.
        if (op.kind === 'review' && !linear) bad = semanticChanges(op).filter(c => writes.some(w => records.get(w.opId)?.kind !== 'review' && !parents.has(w.opId) && overlaps(w.path, c.path)));
        if (bad.length) {
          const causes = [...new Set([op.id, ...writes.filter(w => !parents.has(w.opId) && bad.some(c => overlaps(w.path, c.path))).map(w => w.opId)])].sort();
          conflicts.push({ opId: op.id, causes, paths: bad.map(c => copy(c.path)), reason: 'Concurrent field edit' }); continue;
        }
        try {
          state = op.kind === 'review' ? replayReview(state, op) : applyChanges(state, op.changes, false, true);
          if (op.kind === 'review') scored.push({ causeId: op.id, action: op.action });
          applied.push(op.id); for (const c of semanticChanges(op)) writes.push({ opId: op.id, path: c.path });
        } catch (e) { conflicts.push({ opId: op.id, causes: [op.id], paths: [], reason: e.message }); }
      }
      state.revision = seed.state.revision + applied.length;
      stateCheck(state); return { state, applied, conflicts };
    }
    function eventEvidence(op) { return op.changes.find(c => c.path.length === 2 && c.path[0] === 'events' && c.path[1].id === op.action.eventId)?.after.value; }
    function reviewEffectOverlap(path, action) {
      return overlaps(path, ['entries', { id: action.id }, 'progress', action.mode])
        || overlaps(path, ['events', { id: action.eventId }]);
    }
    function replayReview(state, op) {
      const existing = state.events.find(e => e.id === op.action.eventId);
      if (existing) {
        const evidence = event => { const result = copy(event); delete result.prevProgress; delete result.prevIntervalDays; return result; };
        if (equal(evidence(existing), evidence(eventEvidence(op)))) return state;
        throw new Error('Review event id collides with different evidence');
      }
      const next = { ...state, entries: [...state.entries], events: [...state.events] }, action = op.action;
      const index = next.entries.findIndex(e => e.id === action.id), entry = index >= 0 ? copy(next.entries[index]) : null;
      if (!entry) throw new Error('Review word was removed');
      next.entries[index] = entry;
      const old = entry.progress[action.mode];
      entry.progress[action.mode] = { ...Core.schedule(old, action.grade, action.at), reviews: (old?.reviews || 0) + 1,
        correct: (old?.correct || 0) + Number(action.correct), lapses: (old?.lapses || 0) + Number(!action.correct) };
      const original = eventEvidence(op);
      if (!original) throw new Error('Review event evidence absent');
      const event = copy(original);
      if (!action.correct) { event.prevIntervalDays = old?.intervalDays || 0; event.prevProgress = old ? copy(old) : null; }
      next.events.push(event); next.revision = state.revision + 1; return next;
    }
    const result = replay(ordered, true);
    const referenced = new Set(available.flatMap(op => op.parents));
    const heads = available.filter(op => !referenced.has(op.id)).map(op => op.id).sort();
    return { ...result, heads: heads.length ? heads : [seed.id], pending: [...records.values()].filter(op => missing.get(op.id).size).map(op => ({ opId: op.id, reason: 'Missing causal parent', missing: [...missing.get(op.id)].sort() })).sort((a, b) => a.opId < b.opId ? -1 : 1), rejected: [] };
  }
  return { canonical, equal: (a, b) => { checkJSON(a); checkJSON(b); return equal(a, b); }, makeSeed, makeOperation, makeResolution, materialize };
});
