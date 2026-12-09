// Specifications tab (10.2): label/value groups, and titled tables that accept a paste from a spreadsheet.
import type { ClipboardEvent } from 'react';
import type { SpecGroup, SpecTable } from '../types';
import { TextField } from '../ui';
import { parseTsv, type Draft } from './draft';

const MAX_COLS = 12;
const MAX_ROWS = 80;

function swap<T>(list: T[], i: number, j: number): T[] {
  const next = [...list];
  [next[i], next[j]] = [next[j], next[i]];
  return next;
}

export function Specs({ draft, set, errors }: { draft: Draft; set: (patch: Partial<Draft>) => void; errors: Record<string, string> }) {
  const setGroup = (i: number, g: SpecGroup) => set({ specs: draft.specs.map((x, j) => (j === i ? g : x)) });
  const setTable = (i: number, t: SpecTable) => set({ spec_tables: draft.spec_tables.map((x, j) => (j === i ? t : x)) });

  return (
    <div className="stack">
      <section className="panel stack" aria-labelledby="s-groups">
        <div className="panel__head" style={{ marginBottom: 0 }}>
          <h2 id="s-groups">Specification groups</h2>
          <span className="muted">Each group is a titled list of label and value rows, e.g. “Sensor: Resolution, 640 × 512”.</span>
        </div>
        {errors.specs ? <span className="field__error">{errors.specs}</span> : null}
        {draft.specs.map((g, gi) => (
          <fieldset className="group" key={gi} style={{ margin: 0 }}>
            <legend className="sr-only">Group {gi + 1}</legend>
            <div className="group__head">
              <TextField label={`Group ${gi + 1} title`} value={g.title} onChange={(v) => setGroup(gi, { ...g, title: v })} error={errors[`specs.${gi}`]} />
              <div className="row">
                <button type="button" className="btn btn--sm btn--icon" aria-label={`Move group ${gi + 1} up`} disabled={gi === 0} onClick={() => set({ specs: swap(draft.specs, gi, gi - 1) })}>
                  ↑
                </button>
                <button
                  type="button"
                  className="btn btn--sm btn--icon"
                  aria-label={`Move group ${gi + 1} down`}
                  disabled={gi === draft.specs.length - 1}
                  onClick={() => set({ specs: swap(draft.specs, gi, gi + 1) })}
                >
                  ↓
                </button>
                <button type="button" className="btn btn--sm btn--danger" onClick={() => set({ specs: draft.specs.filter((_, j) => j !== gi) })}>
                  Remove group
                </button>
              </div>
            </div>
            {g.rows.map((r, ri) => (
              <div className="spec-row" key={ri}>
                <input
                  className="input input--sm"
                  aria-label={`Group ${gi + 1}, row ${ri + 1} label`}
                  placeholder="Label"
                  value={r.label}
                  onChange={(e) => setGroup(gi, { ...g, rows: g.rows.map((x, j) => (j === ri ? { ...x, label: e.target.value } : x)) })}
                />
                <input
                  className="input input--sm"
                  aria-label={`Group ${gi + 1}, row ${ri + 1} value`}
                  placeholder="Value"
                  value={r.value}
                  onChange={(e) => setGroup(gi, { ...g, rows: g.rows.map((x, j) => (j === ri ? { ...x, value: e.target.value } : x)) })}
                />
                <div className="row" style={{ gap: 4, flexWrap: 'nowrap' }}>
                  <button type="button" className="btn btn--sm btn--icon" aria-label={`Move row ${ri + 1} up`} disabled={ri === 0} onClick={() => setGroup(gi, { ...g, rows: swap(g.rows, ri, ri - 1) })}>
                    ↑
                  </button>
                  <button
                    type="button"
                    className="btn btn--sm btn--icon"
                    aria-label={`Move row ${ri + 1} down`}
                    disabled={ri === g.rows.length - 1}
                    onClick={() => setGroup(gi, { ...g, rows: swap(g.rows, ri, ri + 1) })}
                  >
                    ↓
                  </button>
                  <button type="button" className="btn btn--sm btn--icon btn--ghost" aria-label={`Remove row ${ri + 1}`} onClick={() => setGroup(gi, { ...g, rows: g.rows.filter((_, j) => j !== ri) })}>
                    ✕
                  </button>
                </div>
              </div>
            ))}
            <div>
              <button type="button" className="btn btn--sm" disabled={g.rows.length >= 60} onClick={() => setGroup(gi, { ...g, rows: [...g.rows, { label: '', value: '' }] })}>
                Add row
              </button>
            </div>
          </fieldset>
        ))}
        <div>
          <button type="button" className="btn" disabled={draft.specs.length >= 12} onClick={() => set({ specs: [...draft.specs, { title: '', rows: [{ label: '', value: '' }] }] })}>
            Add group
          </button>
        </div>
      </section>

      <section className="panel stack" aria-labelledby="s-tables">
        <div className="panel__head" style={{ marginBottom: 0 }}>
          <h2 id="s-tables">Tables</h2>
          <span className="muted">For comparisons across models. Tip: copy cells in Excel or Google Sheets and paste them into any cell here.</span>
        </div>
        {errors.spec_tables ? <span className="field__error">{errors.spec_tables}</span> : null}
        {draft.spec_tables.map((t, ti) => (
          <TableEditor
            key={ti}
            index={ti}
            table={t}
            error={errors[`spec_tables.${ti}`]}
            onChange={(nt) => setTable(ti, nt)}
            onRemove={() => set({ spec_tables: draft.spec_tables.filter((_, j) => j !== ti) })}
            onMove={(d) => set({ spec_tables: swap(draft.spec_tables, ti, ti + d) })}
            canUp={ti > 0}
            canDown={ti < draft.spec_tables.length - 1}
          />
        ))}
        <div>
          <button
            type="button"
            className="btn"
            disabled={draft.spec_tables.length >= 8}
            onClick={() => set({ spec_tables: [...draft.spec_tables, { title: '', columns: ['', ''], rows: [['', '']] }] })}
          >
            Add table
          </button>
        </div>
      </section>
    </div>
  );
}

function TableEditor(props: {
  index: number;
  table: SpecTable;
  error?: string;
  onChange: (t: SpecTable) => void;
  onRemove: () => void;
  onMove: (d: -1 | 1) => void;
  canUp: boolean;
  canDown: boolean;
}) {
  const { index, table: t, error, onChange, onRemove, onMove, canUp, canDown } = props;
  const n = t.columns.length;

  /** A paste with tabs or line breaks fills the grid from the cell it lands in (row -1 is the header). */
  function paste(e: ClipboardEvent<HTMLInputElement>, row: number, col: number) {
    const text = e.clipboardData.getData('text/plain');
    if (!/[\t\n]/.test(text.replace(/\n+$/, ''))) return;
    e.preventDefault();
    const cells = parseTsv(text);
    const matrix = [[...t.columns], ...t.rows.map((r) => [...r])];
    const top = row + 1;
    cells.forEach((line, i) =>
      line.forEach((v, j) => {
        const r = top + i;
        const c = col + j;
        if (r > MAX_ROWS || c >= MAX_COLS) return;
        while (matrix.length <= r) matrix.push(new Array(matrix[0].length).fill(''));
        if (c >= matrix[0].length) matrix.forEach((m) => m.push(...new Array(c + 1 - m.length).fill('')));
        matrix[r][c] = v.trim();
      }),
    );
    onChange({ ...t, columns: matrix[0], rows: matrix.slice(1) });
  }

  return (
    <fieldset className="group" style={{ margin: 0 }}>
      <legend className="sr-only">Table {index + 1}</legend>
      <div className="group__head">
        <TextField label={`Table ${index + 1} title`} value={t.title} onChange={(v) => onChange({ ...t, title: v })} error={error} />
        <div className="row">
          <button type="button" className="btn btn--sm btn--icon" aria-label={`Move table ${index + 1} up`} disabled={!canUp} onClick={() => onMove(-1)}>
            ↑
          </button>
          <button type="button" className="btn btn--sm btn--icon" aria-label={`Move table ${index + 1} down`} disabled={!canDown} onClick={() => onMove(1)}>
            ↓
          </button>
          <button type="button" className="btn btn--sm btn--danger" onClick={onRemove}>
            Remove table
          </button>
        </div>
      </div>
      <div className="grid-table">
        <table>
          <thead>
            <tr>
              {t.columns.map((c, ci) => (
                <th key={ci} scope="col">
                  <input
                    className="input input--sm"
                    aria-label={`Table ${index + 1}, column ${ci + 1} heading`}
                    placeholder={`Heading ${ci + 1}`}
                    value={c}
                    onChange={(e) => onChange({ ...t, columns: t.columns.map((x, j) => (j === ci ? e.target.value : x)) })}
                    onPaste={(e) => paste(e, -1, ci)}
                  />
                </th>
              ))}
              <th>
                <span className="sr-only">Row actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {t.rows.map((r, ri) => (
              <tr key={ri}>
                {r.map((cell, ci) => (
                  <td key={ci}>
                    <input
                      className="input input--sm"
                      aria-label={`Table ${index + 1}, row ${ri + 1}, column ${ci + 1}`}
                      value={cell}
                      onChange={(e) => onChange({ ...t, rows: t.rows.map((row, j) => (j === ri ? row.map((x, k) => (k === ci ? e.target.value : x)) : row)) })}
                      onPaste={(e) => paste(e, ri, ci)}
                    />
                  </td>
                ))}
                <td>
                  <button type="button" className="btn btn--sm btn--icon btn--ghost" aria-label={`Remove row ${ri + 1}`} onClick={() => onChange({ ...t, rows: t.rows.filter((_, j) => j !== ri) })}>
                    ✕
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="row">
        <button type="button" className="btn btn--sm" disabled={t.rows.length >= MAX_ROWS} onClick={() => onChange({ ...t, rows: [...t.rows, new Array(n).fill('')] })}>
          Add row
        </button>
        <button
          type="button"
          className="btn btn--sm"
          disabled={n >= MAX_COLS}
          onClick={() => onChange({ ...t, columns: [...t.columns, ''], rows: t.rows.map((r) => [...r, '']) })}
        >
          Add column
        </button>
        <button
          type="button"
          className="btn btn--sm"
          disabled={n <= 2}
          onClick={() => onChange({ ...t, columns: t.columns.slice(0, -1), rows: t.rows.map((r) => r.slice(0, -1)) })}
        >
          Remove last column
        </button>
      </div>
    </fieldset>
  );
}
