import { useState } from 'react';
import { parsePromiseTime } from '../utils/promiseTime';
﻿import React from 'react';
import { buildDemoRxDataUrl } from '../utils/ontarioRx';

export interface IntakePatientFields {
  patientName: string;
  dob: string;
  healthCard: string;
  address: string;
  phone: string;
}

export interface IntakeRecordItem {
  id: string;
  txNumber: string;
  promiseCode?: string;
  sourceName?: string;
  imageUrl?: string;
  fields: IntakePatientFields;
}

interface IntakeSplitViewProps {
  onUpdatePromiseTime?: (rxId: string, rawInput: string) => void;
  items: IntakeRecordItem[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  onUploadClick: () => void;
  onScanClick: () => void;
  onLoadDemo: (demoNum: 1 | 2 | 3, txNumber: string, imageUrl: string, fields: IntakePatientFields) => void;
  onUpdateField: (id: string, key: keyof IntakePatientFields, value: string) => void;
  onAutoIntake: (id: string) => void;
  onSubmitToDataEntry: (id: string) => void;
}

const DEMO_PRESETS: Record<1 | 2 | 3, { label: string; fields: IntakePatientFields }> = {
  1: {
    label: 'Demo_Prescription_1.svg',
    fields: {
      patientName: 'Priya Patel',
      dob: '1988-04-12',
      healthCard: '4812-903-411-YM',
      address: '120 Bremner Blvd, Toronto, ON',
      phone: '416-555-0181',
    },
  },
  2: {
    label: 'Demo_Prescription_2.svg',
    fields: {
      patientName: 'David Kowalski',
      dob: '1975-09-23',
      healthCard: '9921-440-118-DK',
      address: '55 Bloor St E, Toronto, ON',
      phone: '416-555-0182',
    },
  },
  3: {
    label: 'Demo_Prescription_3.svg',
    fields: {
      patientName: 'Hannah Singh',
      dob: '1994-01-07',
      healthCard: '3109-552-884-HS',
      address: '18 Yonge St, Toronto, ON',
      phone: '416-555-0183',
    },
  },
};

export function generateUniqueTxNumber(existingTxNumbers: Iterable<string>): string {
  const used = new Set(existingTxNumbers);
  for (let i = 0; i < 500; i += 1) {
    const partA = String(Math.floor(100000 + Math.random() * 900000));
    const partB = String(Math.floor(10 + Math.random() * 89));
    const candidate = `TX-${partA}-${partB}`;
    if (!used.has(candidate)) return candidate;
  }
  return `TX-${Date.now().toString().slice(-6)}-${String(Math.floor(10 + Math.random() * 89))}`;
}

export const IntakeSplitView: React.FC<IntakeSplitViewProps> = ({
  items,
  selectedId,
  onSelect,
  onUploadClick,
  onScanClick,
  onLoadDemo,
  onUpdatePromiseTime,
  onUpdateField,
  onAutoIntake,
  onSubmitToDataEntry,
}) => {
  const [promiseDraft, setPromiseDraft] = useState('');
  const [promiseDraftById, setPromiseDraftById] = useState<Record<string, string>>({});
  const [promiseError, setPromiseError] = useState<string>('');
  const [editingPromise, setEditingPromise] = useState(false);
  const current = items.find((r) => r.id === selectedId) ?? items[0] ?? null;
  const existingTx = items.map((r) => r.txNumber);

  const handleDemo = (demoNum: 1 | 2 | 3) => {
    const txNumber = generateUniqueTxNumber(existingTx);
    const imageUrl = buildDemoRxDataUrl(demoNum, txNumber);
    onLoadDemo(demoNum, txNumber, imageUrl, { ...DEMO_PRESETS[demoNum].fields });
  };

    
  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#cfd9d4] bg-white p-4">
        <div>
          <h2 className="text-base font-bold text-[#182422]">Intake Queue</h2>
          <p className="text-xs text-[#5c6d67]">{items.length} prescription(s) in Intake</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onUploadClick}
            className="rounded-lg border border-[#3a524d] bg-[#243532] px-3 py-1.5 text-xs font-semibold text-white"
          >
            Upload Rx
          </button>
          <button
            type="button"
            onClick={onScanClick}
            className="rounded-lg bg-[#1f6b5b] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#185649]"
          >
            Scan Rx
          </button>
          <button
            type="button"
            onClick={() => handleDemo(1)}
            className="rounded-lg border border-[#cfd9d4] bg-[#f8faf9] px-2.5 py-1.5 text-xs font-semibold text-[#182422]"
          >
            Load Demo Prescription 1
          </button>
          <button
            type="button"
            onClick={() => handleDemo(2)}
            className="rounded-lg border border-[#cfd9d4] bg-[#f8faf9] px-2.5 py-1.5 text-xs font-semibold text-[#182422]"
          >
            Load Demo Prescription 2
          </button>
          <button
            type="button"
            onClick={() => handleDemo(3)}
            className="rounded-lg border border-[#cfd9d4] bg-[#f8faf9] px-2.5 py-1.5 text-xs font-semibold text-[#182422]"
          >
            Load Demo Prescription 3
          </button>
        </div>
      </div>

      {items.length > 1 && (
        <div className="flex flex-wrap gap-2">
          {items.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelect(item.id)}
              className={`rounded-lg border px-3 py-1.5 font-mono text-xs font-bold ${
                current?.id === item.id
                  ? 'border-[#1f6b5b] bg-[#e6f3ee] text-[#182422]'
                  : 'border-[#cfd9d4] bg-white text-[#5c6d67]'
              }`}
            >
              {item.txNumber}
            </button>
          ))}
        </div>
      )}

      {!current ? (
        <div className="rounded-xl border border-dashed border-[#b8c7c0] bg-white p-8 text-center text-xs text-[#5c6d67]">
          No prescriptions in Intake. Upload, scan, or load Demo Prescription 1 / 2 / 3 above.
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:[grid-template-columns:40%_minmax(0,60%)]">
          <div className="overflow-hidden rounded-xl border border-[#cfd9d4] bg-white p-3">
            {current.imageUrl ? (
              <img
                src={current.imageUrl}
                alt={`Prescription ${current.txNumber}`}
                className="max-h-[680px] w-full rounded-lg bg-[#f8faf9] object-contain"
              />
            ) : (
              <div className="flex h-80 items-center justify-center rounded-lg bg-[#f8faf9] p-4 text-center text-xs text-[#5c6d67]">
                No image attached to {current.txNumber}.
              </div>
            )}
          </div>

          <div className="flex flex-col justify-between space-y-4 rounded-xl border border-[#cfd9d4] bg-white p-4">
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#e3eae6] pb-3">
                <div className="flex items-center gap-2">
                  <span className="font-mono text-sm font-bold text-[#1f6b5b]">{current.txNumber}</span>
                  <span className="rounded bg-[#182422] px-2 py-0.5 text-[11px] font-semibold text-white">
                    <>
      <button
        type="button"
        onClick={() => {
          setPromiseDraft(current.promiseCode || 'W15');
          setEditingPromise((v: boolean) => !v);
        }}
        title="Click to change pickup promise time (U, W, W30, 1h, 1d, or date/time)"
        className="cursor-pointer underline decoration-dotted"
      >
        <>
      <button
        type="button"
        onClick={() => {
          setPromiseDraft(current.promiseCode || 'W15');
          setEditingPromise((v: boolean) => !v);
        }}
        className="cursor-pointer underline decoration-dotted"
      >
        {current.promiseCode || 'Promise Time Not Set'}
      </button>
      {editingPromise && (
        <span className="ml-2 inline-flex flex-wrap items-center gap-1">
          <input
            value={promiseDraft}
            onChange={(e) => setPromiseDraft(e.target.value)}
            placeholder="U, W, W30, 2h, 1d"
            className="w-24 rounded border border-slate-300 bg-white px-1.5 py-0.5 font-mono text-xs text-slate-900"
          />
          <input
            type="datetime-local"
            onChange={(e) => { if (e.target.value) setPromiseDraft(e.target.value); }}
            className="rounded border border-slate-300 bg-white px-1 py-0.5 text-xs text-slate-900"
          />
          <button
            type="button"
            onClick={() => {
              onUpdatePromiseTime?.(current.id, promiseDraft);
              setEditingPromise(false);
            }}
            className="rounded bg-emerald-700 px-2 py-0.5 text-xs font-semibold text-white"
          >
            Set
          </button>
        </span>
      )}
    </>
      </button>
      {editingPromise && (
        <span className="ml-2 inline-flex items-center gap-1">
          <input
            value={promiseDraft}
            onChange={(e) => setPromiseDraft(e.target.value)}
            placeholder="U, W30, 2h, 1d"
            className="w-24 rounded border border-slate-300 bg-white px-1.5 py-0.5 font-mono text-xs text-slate-900"
          />
          <input
            type="datetime-local"
            onChange={(e) => { if (e.target.value) setPromiseDraft(e.target.value); }}
            className="rounded border border-slate-300 bg-white px-1 py-0.5 text-xs text-slate-900"
          />
          <button
            type="button"
            onClick={() => {
              onUpdatePromiseTime?.(current.id, promiseDraft);
              setEditingPromise(false);
            }}
            className="rounded bg-emerald-700 px-2 py-0.5 text-xs font-semibold text-white"
          >
            Set
          </button>
        </span>
      )}
    </>
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => onAutoIntake(current.id)}
                  className="rounded-lg border border-[#1f6b5b] bg-[#e6f3ee] px-3 py-1.5 text-xs font-semibold text-[#1f6b5b] hover:bg-[#d4ebe2]"
                >
                  Auto Intake
                </button>
              </div>

              <div className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-2">
                <label className="space-y-1">
                  <span className="font-semibold text-[#5c6d67]">Patient Name</span>
                  <input
                    value={current.fields.patientName}
                    onChange={(e) => onUpdateField(current.id, 'patientName', e.target.value)}
                    className="w-full rounded-lg border border-[#c6d1cb] px-3 py-2 text-[#182422]"
                  />
                </label>
                <label className="space-y-1">
                  <span className="font-semibold text-[#5c6d67]">Date of Birth</span>
                  <input
                    type="date"
                    value={current.fields.dob}
                    onChange={(e) => onUpdateField(current.id, 'dob', e.target.value)}
                    className="w-full rounded-lg border border-[#c6d1cb] px-3 py-2 text-[#182422]"
                  />
                </label>
                <label className="space-y-1">
                  <span className="font-semibold text-[#5c6d67]">Health Card # (Optional)</span>
                  <input
                    value={current.fields.healthCard}
                    onChange={(e) => onUpdateField(current.id, 'healthCard', e.target.value)}
                    className="w-full rounded-lg border border-[#c6d1cb] px-3 py-2 text-[#182422]"
                  />
                </label>
                <label className="space-y-1">
                  <span className="font-semibold text-[#5c6d67]">Phone Number</span>
                  <input
                    value={current.fields.phone}
                    onChange={(e) => onUpdateField(current.id, 'phone', e.target.value)}
                    className="w-full rounded-lg border border-[#c6d1cb] px-3 py-2 text-[#182422]"
                  />
                </label>
                <label className="space-y-1 sm:col-span-2">
                  <span className="font-semibold text-[#5c6d67]">Address (Optional)</span>
                  <input
                    value={current.fields.address}
                    onChange={(e) => onUpdateField(current.id, 'address', e.target.value)}
                    className="w-full rounded-lg border border-[#c6d1cb] px-3 py-2 text-[#182422]"
                  />
                </label>
              </div>
            </div>

            <div className="flex flex-col gap-3 border-t border-[#e3eae6] pt-3">
                    <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <label className="text-xs font-bold uppercase tracking-wide text-slate-800">
            Pickup Promise Time (Required before Data Entry)
          </label>
          <span className="text-[11px] font-medium text-emerald-800">
            {(() => {
              const raw = (promiseDraftById[current.id] ?? current.promiseCode ?? '').trim();
              if (!raw) return 'Enter U, U5, W, W30, 20m, 1h, 1d, or pick date/time';
              const p = parsePromiseTime(raw);
              return `Target: ${p.code} (${p.label})`;
            })()}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="text"
            value={promiseDraftById[current.id] ?? current.promiseCode ?? ''}
            onChange={(e) => {
              const v = e.target.value;
              setPromiseError('');
              setPromiseDraftById((prev) => ({ ...prev, [current.id]: v }));
              if (v.trim()) onUpdatePromiseTime?.(current.id, v.trim());
            }}
            placeholder="e.g. U, U5, W, W30, 20m, 2h, 1d"
            className="min-w-[180px] flex-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-mono text-xs text-slate-900"
          />
          <input
            type="datetime-local"
            onChange={(e) => {
              if (!e.target.value) return;
              setPromiseError('');
              setPromiseDraftById((prev) => ({ ...prev, [current.id]: e.target.value }));
              onUpdatePromiseTime?.(current.id, e.target.value);
            }}
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900"
          />
        </div>
        <div className="flex flex-wrap gap-1.5">
          {[
            { label: 'U (5m)', val: 'U' },
            { label: 'W (15m)', val: 'W' },
            { label: 'W30', val: 'W30' },
            { label: '1h', val: '1h' },
            { label: '4h', val: '4h' },
            { label: '1d', val: '1d' },
          ].map((chip) => (
            <button
              key={chip.val}
              type="button"
              onClick={() => {
                setPromiseError('');
                setPromiseDraftById((prev) => ({ ...prev, [current.id]: chip.val }));
                onUpdatePromiseTime?.(current.id, chip.val);
              }}
              className="rounded-full border border-slate-300 bg-white px-2.5 py-0.5 text-[11px] font-medium text-slate-700 hover:border-emerald-600 hover:bg-emerald-50 hover:text-emerald-800"
            >
              {chip.label}
            </button>
          ))}
        </div>
        {promiseError && <p className="text-xs font-semibold text-rose-700">{promiseError}</p>}
      </div>
      <button
        type="button"
        onClick={() => {
          const chosen = (promiseDraftById[current.id] ?? current.promiseCode ?? '').trim();
          if (!chosen) {
            setPromiseError('Select or enter a pickup promise time before submitting to Data Entry.');
            return;
          }
          onUpdatePromiseTime?.(current.id, chosen);
          onSubmitToDataEntry(current.id);
        }}
        className="self-end whitespace-nowrap rounded-lg bg-emerald-700 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-800"
      >
        Submit to Data Entry
      </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
