import { hexToRgb, rgbToHex } from '@opengraffiti/shared';
import { useState } from 'react';
import { hsvToRgb, rgbToHsv } from '../color';
import { PALETTE } from '../palette';
import { useEditor } from '../store';
import { Section, Slider } from './fields';

function Swatch({
  hex,
  name,
  active,
  onPick,
}: {
  hex: string;
  name: string;
  active: boolean;
  onPick: () => void;
}) {
  return (
    <button
      type="button"
      title={name}
      aria-label={name}
      aria-pressed={active}
      onClick={onPick}
      className="size-6 rounded-md border border-black/40 outline-offset-1 hover:scale-110 focus-visible:outline-2 focus-visible:outline-neon-cyan aria-pressed:outline-2 aria-pressed:outline-white"
      style={{ background: hex }}
    />
  );
}

/** Palette de teintes nommées, sélecteur libre TSV + hexadécimal, couleurs récentes. */
export function ColorPanel() {
  const color = useEditor((s) => s.color);
  const recent = useEditor((s) => s.recent);
  const setColor = useEditor((s) => s.setColor);
  const [family, setFamily] = useState(0);
  const [hexInput, setHexInput] = useState<string | null>(null);
  const hsv = rgbToHsv(hexToRgb(color));
  const updateHsv = (patch: Partial<typeof hsv>) => {
    setColor(rgbToHex(hsvToRgb({ ...hsv, ...patch })));
  };
  const named = PALETTE.flatMap((f) => f.colors).find((c) => c.hex === color)?.name;

  return (
    <Section title="Couleur">
      <div className="flex items-center gap-3">
        <span
          className="size-10 shrink-0 rounded-lg border border-concrete-700"
          style={{ background: color }}
        />
        <div className="min-w-0">
          <p className="truncate text-sm">{named ?? 'Couleur libre'}</p>
          <input
            aria-label="Code hexadécimal"
            value={hexInput ?? color}
            onChange={(event) => {
              setHexInput(event.target.value);
              if (/^#[0-9a-f]{6}$/i.test(event.target.value)) setColor(event.target.value);
            }}
            onBlur={() => {
              setHexInput(null);
            }}
            className="w-24 rounded border border-concrete-700 bg-concrete-950 px-2 py-0.5 font-mono text-xs"
          />
        </div>
      </div>

      {recent.length > 0 && (
        <div>
          <p className="mb-1 text-xs text-concrete-400">Récentes</p>
          <div className="flex flex-wrap gap-1">
            {recent.map((hex) => (
              <Swatch
                key={hex}
                hex={hex}
                name={hex}
                active={hex === color}
                onPick={() => {
                  setColor(hex);
                }}
              />
            ))}
          </div>
        </div>
      )}

      <div>
        <label className="sr-only" htmlFor="palette-family">
          Famille de teintes
        </label>
        <select
          id="palette-family"
          value={family}
          onChange={(event) => {
            setFamily(Number(event.target.value));
          }}
          className="mb-2 w-full rounded border border-concrete-700 bg-concrete-950 px-2 py-1 text-sm"
        >
          {PALETTE.map((f, i) => (
            <option key={f.name} value={i}>
              {f.name}
            </option>
          ))}
        </select>
        <div className="grid grid-cols-5 gap-1.5">
          {PALETTE[family]?.colors.map((c) => (
            <Swatch
              key={c.hex + c.name}
              hex={c.hex}
              name={c.name}
              active={c.hex === color}
              onPick={() => {
                setColor(c.hex);
              }}
            />
          ))}
        </div>
      </div>

      <Slider
        label="Teinte"
        value={Math.round(hsv.h)}
        min={0}
        max={359}
        format={(v) => `${String(v)}°`}
        onChange={(h) => {
          updateHsv({ h });
        }}
      />
      <Slider
        label="Saturation"
        value={Math.round(hsv.s * 100)}
        min={0}
        max={100}
        format={(v) => `${String(v)} %`}
        onChange={(s) => {
          updateHsv({ s: s / 100 });
        }}
      />
      <Slider
        label="Luminosité"
        value={Math.round(hsv.v * 100)}
        min={0}
        max={100}
        format={(v) => `${String(v)} %`}
        onChange={(v) => {
          updateHsv({ v: v / 100 });
        }}
      />
    </Section>
  );
}
