import { useId, useState, type PointerEvent } from 'react';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { HatGlasses, RotateCcw, Snowflake, X } from 'lucide-react';
import { useSeasonalWorldState } from '@/lib/seasonal-world-state';

type Snowman = { id: string; x: number; balls: number; accessories: string[] };
type WinterState = {
  snowmen: Snowman[];
  fortBlocks: number;
  trails: number[];
  foxFound: boolean;
};
type WinterWorldProps = {
  userId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
};
type DragState =
  | { kind: 'ball'; pointerId: number }
  | { kind: 'snowman'; pointerId: number; id: string; originX: number; pointerX: number }
  | null;
type Accessory = 'carrot' | 'coal' | 'hat' | 'scarf';

const MAX_SNOWMEN = 8;
const DEFAULT_WINTER: WinterState = {
  snowmen: [],
  fortBlocks: 0,
  trails: [],
  foxFound: false,
};
const ACCESSORIES: { id: Accessory; label: string }[] = [
  { id: 'carrot', label: 'Carrot nose' },
  { id: 'coal', label: 'Coal eyes and buttons' },
  { id: 'hat', label: 'Top hat' },
  { id: 'scarf', label: 'Scarf' },
];

function normalizeWinter(value: unknown): WinterState | null {
  if (!value || typeof value !== 'object') return null;
  const record = value as Record<string, unknown>;
  if (
    !Array.isArray(record.snowmen) ||
    record.snowmen.length > MAX_SNOWMEN ||
    !Number.isInteger(record.fortBlocks) ||
    (record.fortBlocks as number) < 0 ||
    (record.fortBlocks as number) > 16 ||
    !Array.isArray(record.trails) ||
    record.trails.length > 40 ||
    !record.trails.every(x => typeof x === 'number' && Number.isFinite(x) && x >= 100 && x <= 900) ||
    typeof record.foxFound !== 'boolean'
  ) return null;
  const snowmen: Snowman[] = [];
  for (const candidate of record.snowmen) {
    if (!candidate || typeof candidate !== 'object') return null;
    const snowman = candidate as Record<string, unknown>;
    if (
      typeof snowman.id !== 'string' ||
      typeof snowman.x !== 'number' ||
      !Number.isFinite(snowman.x) ||
      snowman.x < 130 ||
      snowman.x > 870 ||
      !Number.isInteger(snowman.balls) ||
      (snowman.balls as number) < 1 ||
      (snowman.balls as number) > 3 ||
      !Array.isArray(snowman.accessories) ||
      !snowman.accessories.every(item => item === 'carrot' || item === 'coal' || item === 'hat' || item === 'scarf')
    ) return null;
    snowmen.push({
      id: snowman.id,
      x: snowman.x,
      balls: snowman.balls as number,
      accessories: [...new Set(snowman.accessories as Accessory[])],
    });
  }
  return {
    snowmen,
    fortBlocks: record.fortBlocks as number,
    trails: record.trails as number[],
    foxFound: record.foxFound,
  };
}

function winterPoint(svg: SVGSVGElement, clientX: number, clientY: number) {
  const point = svg.createSVGPoint();
  point.x = clientX;
  point.y = clientY;
  const matrix = svg.getScreenCTM();
  return matrix ? point.matrixTransform(matrix.inverse()) : { x: clientX, y: clientY };
}

function SnowflakeShape({ size = 1, color = '#effaff' }: { size?: number; color?: string }) {
  return (
    <g transform={`scale(${size})`} fill="none" stroke={color} strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round">
      <path d="M0-18v36M-15-9l30 18M-15 9l30-18" />
      <path d="M0-18l-5 5m5-5l5 5M0 18l-5-5m5 5l5-5M-15-9h7m-7 0l2 7M15 9H8m7 0l-2-7M-15 9h7m-7 0l2-7M15-9H8m7 0l-2 7" />
      <circle r="2" fill={color} stroke="none" />
    </g>
  );
}

function SnowmanArtwork({ snowman, selected, onSelect, interactive }: {
  snowman: Snowman;
  selected: boolean;
  onSelect?: (id: string) => void;
  interactive: boolean;
}) {
  const x = snowman.x;
  const features = snowman.accessories;
  const has = (accessory: Accessory) => features.includes(accessory);
  return (
    <g
      className={`winter-snowman${selected ? ' winter-snowman--selected' : ''}`}
      transform={`translate(${x} 0)`}
      role={interactive ? 'button' : undefined}
      tabIndex={interactive ? 0 : undefined}
      aria-label={interactive ? `Snowman with ${snowman.balls} snowballs${selected ? ', selected' : ''}. Select to add accessories or drag to move.` : undefined}
      data-testid={interactive ? `winter-snowman-${snowman.id}` : undefined}
      data-snowman-id={interactive ? snowman.id : undefined}
      data-snowballs={interactive ? snowman.balls : undefined}
      data-accessories={interactive ? features.join(' ') : undefined}
      onClick={interactive ? event => {
        event.stopPropagation();
        onSelect?.(snowman.id);
      } : undefined}
      onKeyDown={interactive ? event => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          event.stopPropagation();
          onSelect?.(snowman.id);
        }
      } : undefined}
    >
      {snowman.balls >= 1 && <circle cy="544" r="37" fill="#fbfeff" stroke="#bfd8e6" strokeWidth="4" />}
      {snowman.balls >= 2 && <circle cy="492" r="27" fill="#fbfeff" stroke="#bfd8e6" strokeWidth="4" />}
      {snowman.balls >= 3 && <circle cy="451" r="19" fill="#fbfeff" stroke="#bfd8e6" strokeWidth="4" />}
      {snowman.balls >= 3 && has('coal') && (
        <g fill="#4a5964">
          <circle cx="-7" cy="447" r="2.5" /><circle cx="7" cy="447" r="2.5" />
          <circle cy="482" r="3" /><circle cy="493" r="3" /><circle cy="504" r="3" />
        </g>
      )}
      {snowman.balls >= 3 && has('carrot') && (
        <path d="M5 454l24 7-24 5Z" fill="#ed934b" stroke="#bd6a39" strokeWidth="2" strokeLinejoin="round" />
      )}
      {snowman.balls >= 3 && has('hat') && (
        <g>
          <path d="M-23 429h46l-5-8h-36Z" fill="#344b60" stroke="#23394d" strokeWidth="2" />
          <path d="M-14 420l2-21h24l2 21Z" fill="#425d72" stroke="#23394d" strokeWidth="2" />
          <path d="M-12 414h23" stroke="#d45d57" strokeWidth="5" />
        </g>
      )}
      {snowman.balls >= 2 && has('scarf') && (
        <g fill="none" stroke="#d95e61" strokeWidth="8" strokeLinecap="round" strokeLinejoin="round">
          <path d="M-21 471q20 13 42 0" /><path d="M11 476l-2 19" />
        </g>
      )}
      {interactive && <ellipse cy="496" rx="49" ry="97" fill="transparent" />}
    </g>
  );
}

function WinterArtwork({
  state,
  decorative = false,
  selectedSnowmanId,
  onSelectSnowman,
  onAddSnowball,
  onAddTrail,
  onDiscoverFox,
  onPointerDown,
  onPointerMove,
  onPointerUp,
  previewSnowman,
  previewBall,
}: {
  state: WinterState;
  decorative?: boolean;
  selectedSnowmanId?: string | null;
  onSelectSnowman?: (id: string) => void;
  onAddSnowball?: () => void;
  onAddTrail?: (x: number) => void;
  onDiscoverFox?: () => void;
  onPointerDown?: (event: PointerEvent<SVGSVGElement>) => void;
  onPointerMove?: (event: PointerEvent<SVGSVGElement>) => void;
  onPointerUp?: (event: PointerEvent<SVGSVGElement>) => void;
  previewSnowman?: { id: string; x: number } | null;
  previewBall?: { x: number; y: number } | null;
}) {
  const id = `winter-${useId().replace(/:/g, '')}`;
  const interactive = !decorative;
  return (
    <svg
      className={`winter-scene${decorative ? ' winter-scene--ambient' : ''}`}
      viewBox="0 0 1000 620"
      preserveAspectRatio={decorative ? 'xMidYMid slice' : 'xMidYMid meet'}
      role={decorative ? undefined : 'group'}
      aria-label={decorative ? undefined : 'Interactive winter snowy world'}
      aria-hidden={decorative || undefined}
      focusable="false"
      data-testid={decorative ? 'winter-world-backdrop' : 'winter-snow-scene'}
      onPointerDown={interactive ? onPointerDown : undefined}
      onPointerMove={interactive ? onPointerMove : undefined}
      onPointerUp={interactive ? onPointerUp : undefined}
      onPointerCancel={interactive ? onPointerUp : undefined}
    >
      <defs>
        <linearGradient id={`${id}-sky`} x2="0" y2="1">
          <stop stopColor="#415f89" />
          <stop offset=".54" stopColor="#90b5d1" />
          <stop offset="1" stopColor="#d7e8ee" />
        </linearGradient>
        <linearGradient id={`${id}-snow`} x2="0" y2="1">
          <stop stopColor="#fff" />
          <stop offset="1" stopColor="#dbeaf0" />
        </linearGradient>
        <filter id={`${id}-glow`} x="-70%" y="-70%" width="240%" height="240%">
          <feGaussianBlur stdDeviation="11" />
        </filter>
      </defs>
      <rect width="1000" height="620" fill={`url(#${id}-sky)`} />
      <circle cx="204" cy="99" r="77" fill="#d9eaff" opacity=".14" />
      <path d="M0 300q154-96 296-10 155-80 304-2 186-78 400 6v109H0Z" fill="#8099ab" opacity=".72" />
      <path d="M0 349q174-68 332 2 189-82 363-4 146-60 305 1v98H0Z" fill="#a8bfca" />
      <path d="M0 391q142-47 282-6t267-4q204-51 451 12v227H0Z" fill={`url(#${id}-snow)`} />
      <path d="M0 440q144-33 292-3t294-3q200-41 414 10" fill="none" stroke="#c6dce5" strokeWidth="6" opacity=".78" />

      {[95, 160, 843, 913].map((x, index) => (
        <g key={x} className="winter-pine" transform={`translate(${x} ${index % 2 ? 368 : 395})`}>
          <path d="M-8 20h16v48H-8Z" fill="#6a594e" />
          <path d="M0-196l-59 92h36l-63 81h45l-58 78H99l-58-78h45l-63-81h36Z" fill={index % 2 ? '#295c62' : '#2c6870'} stroke="#1f4d57" strokeWidth="5" strokeLinejoin="round" />
          <path d="M0-174l-38 62h23l-45 63h30l-48 65h156l-48-65h30l-45-63h23Z" fill="#eef7f7" opacity=".9" />
          <path d="M-37-111l23 8m28 30l22 10m-63 50l28 8" stroke="#fff" strokeWidth="6" strokeLinecap="round" opacity=".9" />
        </g>
      ))}

      <g className="winter-cabin" transform="translate(690 310)">
        <path d="M-86 9l86-72 88 72v114H-86Z" fill="#815b4b" stroke="#553e39" strokeWidth="7" strokeLinejoin="round" />
        <path d="M-101 8L0-77 102 8" fill="none" stroke="#f8ffff" strokeWidth="20" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M-18 123V49q18-20 37 0v74Z" fill="#68473d" stroke="#4d3832" strokeWidth="5" />
        <rect x="-63" y="33" width="31" height="31" rx="3" fill="#ffd47a" stroke="#60443a" strokeWidth="5" />
        <rect x="36" y="33" width="31" height="31" rx="3" fill="#ffd47a" stroke="#60443a" strokeWidth="5" />
        <path d="M-49 37v23m-11-12h24m47-11v23m-11-12h24" stroke="#a56d43" strokeWidth="4" />
        <path d="M-67 30h39m-39 39h39m60-39h39m-39 39h39" stroke="#f9f4e3" strokeWidth="7" strokeLinecap="round" />
        <path d="M53-75v-37q0-13 12-13t12 13v59" fill="#7b5143" stroke="#553e39" strokeWidth="5" />
        <path d="M51-122h29m-36 11h42" stroke="#f8ffff" strokeWidth="9" strokeLinecap="round" />
        <circle cx="0" cy="-35" r="60" fill="#ffc756" opacity=".27" filter={`url(#${id}-glow)`} />
      </g>

      {state.trails.map((x, index) => (
        <path
          key={`trail-${index}`}
          className="winter-snow-trail"
          d={`M${x} 445q-22 26 4 57t-7 78q-7 22 17 42`}
          fill="none"
          stroke="#88bed3"
          strokeWidth="5"
          strokeLinecap="round"
          strokeDasharray="2 12"
          opacity=".8"
        />
      ))}

      {[0, 1, 2, 3, 4, 5].map((index) => {
        const x = 170 + index * 138;
        const y = 110 + (index * 67) % 178;
        return (
          <g
            key={`snowflake-${index}`}
            className={`winter-falling-snowflake winter-falling-snowflake--${index + 1}`}
            transform={`translate(${x} ${y})`}
            role={interactive ? 'button' : undefined}
            tabIndex={interactive ? 0 : undefined}
            aria-label={interactive ? 'Catch the falling snowflake to leave a snow trail' : undefined}
            data-testid={interactive ? `winter-snowflake-${index + 1}` : undefined}
            onClick={interactive ? event => {
              event.stopPropagation();
              onAddTrail?.(x);
            } : undefined}
            onKeyDown={interactive ? event => {
              if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault();
                onAddTrail?.(x);
              }
            } : undefined}
          >
            <g className="winter-snowflake-motion">
              <SnowflakeShape size={index % 2 ? .72 : 1} />
            </g>
            {interactive && <circle r="28" fill="transparent" />}
          </g>
        );
      })}

      {Array.from({ length: state.fortBlocks }, (_, index) => {
        const column = index % 4;
        const row = Math.floor(index / 4);
        return (
          <g key={`fort-${index}`} className="winter-fort-block" transform={`translate(${755 + column * 36} ${581 - row * 29})`}>
            <path d="M0 0l7-21h25l7 21Z" fill="#edf8fc" stroke="#b7d1dc" strokeWidth="3" strokeLinejoin="round" />
            <path d="M9-15h20" stroke="#fff" strokeWidth="4" strokeLinecap="round" />
          </g>
        );
      })}
      {interactive && (
        <g
          className="winter-snowball-source"
          transform="translate(94 565)"
          role="button"
          tabIndex={0}
          aria-label="Snowball. Drag it to the snowy ground to start or build a snowman."
          data-testid="winter-snowball-source"
          data-snowball-source
          onKeyDown={event => {
            if (event.key === 'Enter' || event.key === ' ') {
              event.preventDefault();
              onAddSnowball?.();
            }
          }}
        >
          <circle r="23" fill="#faffff" stroke="#abcbd9" strokeWidth="4" />
          <path d="M-8-7q7-8 15-3" fill="none" stroke="#d4e7ef" strokeWidth="3" strokeLinecap="round" />
        </g>
      )}
      {interactive && previewBall && (
        <g className="winter-drag-snowball" transform={`translate(${previewBall.x} ${previewBall.y})`} aria-hidden="true">
          <circle r="23" fill="#faffff" fillOpacity=".85" stroke="#9bc5d7" strokeWidth="4" strokeDasharray="5 4" />
          <path d="M-8-7q7-8 15-3" fill="none" stroke="#c3e1ec" strokeWidth="3" strokeLinecap="round" />
        </g>
      )}
      {state.snowmen.map(snowman => (
        <SnowmanArtwork
          key={snowman.id}
          snowman={previewSnowman?.id === snowman.id ? { ...snowman, x: previewSnowman.x } : snowman}
          selected={interactive && snowman.id === selectedSnowmanId}
          interactive={interactive}
          onSelect={onSelectSnowman}
        />
      ))}
      {interactive && (
        <g
          className={`winter-fox${state.foxFound ? ' winter-fox--found' : ''}`}
          transform="translate(432 533)"
          role="button"
          tabIndex={0}
          aria-label="Discover the curious winter fox"
          data-testid="winter-fox"
          onClick={onDiscoverFox}
          onKeyDown={event => {
            if (event.key === 'Enter' || event.key === ' ') {
              event.preventDefault();
              onDiscoverFox?.();
            }
          }}
        >
          <path d="M-31 6q-31-31-8-48 23-7 19 29m31 19q34-30 14-50-24-11-22 28Z" fill="#d88156" stroke="#8c5944" strokeWidth="4" />
          <ellipse cy="4" rx="32" ry="22" fill="#d88156" stroke="#8c5944" strokeWidth="4" />
          <path d="M21-4q21-20 39-2-4 25-32 19Z" fill="#d88156" stroke="#8c5944" strokeWidth="4" />
          <path d="M28 0q13-10 26-2-6 14-22 11Z" fill="#f4e3d6" />
          <circle cx="39" cy="-7" r="2.5" fill="#392f30" /><circle cx="56" cy="2" r="3" fill="#392f30" />
          {state.foxFound && <path d="M-25 34q11 15 22 0m3 0q11 15 22 0" fill="none" stroke="#9ebdce" strokeWidth="4" strokeDasharray="2 6" />}
          <ellipse cy="0" rx="55" ry="47" fill="transparent" />
        </g>
      )}
    </svg>
  );
}

export function WinterWorldBackdrop() {
  return (
    <div className="winter-world-backdrop" aria-hidden="true">
      <WinterArtwork state={DEFAULT_WINTER} decorative />
    </div>
  );
}

export function WinterWorld({ userId, open, onOpenChange }: WinterWorldProps) {
  const { state, setState, storageError } = useSeasonalWorldState(
    userId,
    'winter-snow-world',
    DEFAULT_WINTER,
    normalizeWinter,
  );
  const [selectedSnowmanId, setSelectedSnowmanId] = useState<string | null>(null);
  const [accessory, setAccessory] = useState<Accessory>('carrot');
  const [status, setStatus] = useState('Drag a snowball onto the ground, then add details and discover the fox.');
  const [drag, setDrag] = useState<DragState>(null);
  const [previewSnowman, setPreviewSnowman] = useState<{ id: string; x: number } | null>(null);
  const [previewBall, setPreviewBall] = useState<{ x: number; y: number } | null>(null);
  const id = useId();

  const addSnowman = (x?: number) => {
    if (state.snowmen.length >= MAX_SNOWMEN) {
      setStatus('Your snowfield has room for eight snowmen. Move one or reset the world to make more.');
      return;
    }
    const nextId = `snowman-${Date.now()}-${state.snowmen.length}`;
    const position = x ?? Math.min(780, 220 + state.snowmen.length * 90);
    setState(current => ({
      ...current,
      snowmen: [...current.snowmen, { id: nextId, x: Math.max(130, Math.min(870, position)), balls: 1, accessories: [] }],
    }));
    setSelectedSnowmanId(nextId);
    setStatus('A new snowball is ready. Stack two more to make a snowman.');
  };

  const addBall = (snowmanId: string) => {
    const snowman = state.snowmen.find(item => item.id === snowmanId);
    if (!snowman || snowman.balls >= 3) {
      setStatus('That snowman is complete. Add a hat, scarf, face, or start another one.');
      return;
    }
    setState(current => ({
      ...current,
      snowmen: current.snowmen.map(item => item.id === snowmanId ? { ...item, balls: item.balls + 1 } : item),
    }));
    setSelectedSnowmanId(snowmanId);
    setStatus('The snowball settles on top.');
  };

  const handlePointerDown = (event: PointerEvent<SVGSVGElement>) => {
    const target = event.target as Element;
    if (target.closest('[data-snowball-source]')) {
      setDrag({ kind: 'ball', pointerId: event.pointerId });
      setPreviewBall(winterPoint(event.currentTarget, event.clientX, event.clientY));
      event.currentTarget.setPointerCapture(event.pointerId);
      event.preventDefault();
      setStatus('Snowball in hand — drop it on the snowy ground or onto a snowman.');
      return;
    }
    const snowman = target.closest<SVGGElement>('[data-snowman-id]');
    if (!snowman) return;
    const snowmanId = snowman.dataset.snowmanId;
    const snowmanState = state.snowmen.find(item => item.id === snowmanId);
    if (!snowmanId || !snowmanState) return;
    const point = winterPoint(event.currentTarget, event.clientX, event.clientY);
    setDrag({
      kind: 'snowman',
      pointerId: event.pointerId,
      id: snowmanId,
      originX: snowmanState.x,
      pointerX: point.x,
    });
    setSelectedSnowmanId(snowmanId);
    event.currentTarget.setPointerCapture(event.pointerId);
    event.preventDefault();
  };

  const handlePointerMove = (event: PointerEvent<SVGSVGElement>) => {
    const point = winterPoint(event.currentTarget, event.clientX, event.clientY);
    if (drag?.kind === 'ball') {
      setPreviewBall(point);
      return;
    }
    if (!drag || drag.kind !== 'snowman') return;
    setPreviewSnowman({
      id: drag.id,
      x: Math.max(130, Math.min(870, drag.originX + point.x - drag.pointerX)),
    });
  };

  const handlePointerUp = (event: PointerEvent<SVGSVGElement>) => {
    if (!drag || drag.pointerId !== event.pointerId) return;
    if (drag.kind === 'ball') {
      const point = winterPoint(event.currentTarget, event.clientX, event.clientY);
      if (point.y < 430 || point.x < 100 || point.x > 900) {
        setStatus('Drop the snowball on the open snowy ground.');
      } else {
        const nearest = state.snowmen.find(snowman => Math.abs(snowman.x - point.x) < 72);
        if (nearest) addBall(nearest.id);
        else addSnowman(point.x);
      }
    } else if (previewSnowman) {
      setState(current => ({
        ...current,
        snowmen: current.snowmen.map(snowman =>
          snowman.id === drag.id ? { ...snowman, x: previewSnowman.x } : snowman,
        ),
      }));
      setStatus('Your snowman is ready in its new spot.');
    }
    setDrag(null);
    setPreviewSnowman(null);
    setPreviewBall(null);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  };

  const addFortBlock = () => {
    if (state.fortBlocks >= 16) {
      setStatus('This little fort is complete. Build another later or reset the snow world.');
      return;
    }
    setState(current => ({ ...current, fortBlocks: current.fortBlocks + 1 }));
    setStatus('A fresh block of snow joins the fort.');
  };

  const addTrail = (x: number) => {
    setState(current => ({
      ...current,
      trails: [...current.trails, Math.max(100, Math.min(900, x))].slice(-40),
    }));
    setStatus('A tiny snowflake leaves a winding trail across the ground.');
  };

  const reset = () => {
    setState(DEFAULT_WINTER);
    setSelectedSnowmanId(null);
    setAccessory('carrot');
    setPreviewSnowman(null);
    setPreviewBall(null);
    setDrag(null);
    setStatus('The snowy world is ready for a fresh start.');
  };

  const selectedSnowman = state.snowmen.find(snowman => snowman.id === selectedSnowmanId);

  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="spring-world-overlay winter-world-overlay" />
        <DialogPrimitive.Content
          aria-describedby={`${id}-description`}
          className="spring-world-dialog winter-world-dialog"
          data-testid="winter-world-dialog"
        >
          <div className="spring-world-dialog__heading">
            <div>
              <DialogPrimitive.Title className="spring-world-dialog__title">The snowy little world</DialogPrimitive.Title>
              <DialogPrimitive.Description id={`${id}-description`} className="spring-world-dialog__description">
                Make snowmen, build a fort, and follow snowflakes through a quiet winter landscape. Your creations stay with this planner.
              </DialogPrimitive.Description>
            </div>
            <DialogPrimitive.Close className="spring-world-close" aria-label="Close the Winter world">
              <X size={18} aria-hidden="true" />
            </DialogPrimitive.Close>
          </div>

          <div className="spring-world-paper winter-world-frame">
            <WinterArtwork
              state={state}
              selectedSnowmanId={selectedSnowmanId}
              previewSnowman={previewSnowman}
              previewBall={previewBall}
              onAddSnowball={() => selectedSnowman ? addBall(selectedSnowman.id) : addSnowman()}
              onSelectSnowman={snowmanId => {
                setSelectedSnowmanId(snowmanId);
                setStatus('Snowman selected. Add a snowball or choose an accessory.');
              }}
              onAddTrail={addTrail}
              onDiscoverFox={() => {
                setState(current => ({ ...current, foxFound: true }));
                setStatus('A curious fox leaves tiny tracks in the fresh snow.');
              }}
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
            />
            <p className="spring-world-paper__caption">
              <Snowflake size={14} aria-hidden="true" /> Drag snowballs to build or stack; drag a snowman to place it around the snowfield.
            </p>
          </div>

          <div className="winter-world-workbench">
            <div className="winter-world-tools">
              <div className="spring-world-tools__actions">
                <button type="button" className="button button-outline" onClick={() => addSnowman()} data-testid="winter-add-snowman">
                  <Snowflake size={15} aria-hidden="true" /> Build a snowman
                </button>
                <button type="button" className="button button-outline" onClick={addFortBlock} data-testid="winter-add-fort-block">
                  Add a fort block
                </button>
                {selectedSnowman && (
                  <button type="button" className="button button-outline" onClick={() => addBall(selectedSnowman.id)} data-testid="winter-add-snowball">
                    Add snowball
                  </button>
                )}
              </div>
              <span className="spring-world-tools__count" data-testid="winter-world-count">
                {state.snowmen.length}/{MAX_SNOWMEN} snowmen · {state.fortBlocks}/16 fort blocks · {state.trails.length} trails
              </span>
            </div>
            <div className="winter-accessories" role="group" aria-label="Snowman accessories">
              {ACCESSORIES.map(item => (
                <button
                  key={item.id}
                  type="button"
                  className="button button-ghost"
                  aria-pressed={accessory === item.id}
                  disabled={!selectedSnowman}
                  onClick={() => {
                    if (!selectedSnowman) return;
                    setAccessory(item.id);
                    setState(current => ({
                      ...current,
                      snowmen: current.snowmen.map(snowman =>
                        snowman.id === selectedSnowman.id
                          ? { ...snowman, accessories: [...new Set([...snowman.accessories, item.id])] }
                          : snowman,
                      ),
                    }));
                    setStatus(`${item.label} added to your snowman.`);
                  }}
                  data-testid={`winter-accessory-${item.id}`}
                >
                  {item.id === 'hat' ? <HatGlasses size={14} aria-hidden="true" /> : <Snowflake size={14} aria-hidden="true" />}
                  {item.label}
                </button>
              ))}
            </div>
          </div>

          <div className="spring-world-tools">
            <span className="spring-world-tools__count">
              Selected accessory: {ACCESSORIES.find(item => item.id === accessory)?.label ?? 'Carrot nose'}
            </span>
            <button type="button" className="button button-ghost" onClick={reset} data-testid="winter-reset-world">
              <RotateCcw size={14} aria-hidden="true" /> Reset winter
            </button>
          </div>
          <p className="spring-world-status" role="status" aria-live="polite" data-testid="winter-world-status">
            {storageError ?? status}
          </p>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

export default function WinterWorldFeature(props: WinterWorldProps) {
  return (
    <>
      <WinterWorldBackdrop />
      <WinterWorld {...props} />
    </>
  );
}
