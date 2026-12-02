import { useEffect, useId, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { RotateCcw, Shovel, Waves, X } from 'lucide-react';
import { useSeasonalWorldState } from '@/lib/seasonal-world-state';

type Sandcastle = { id: string; x: number; levels: number };
type SummerState = {
  castles: Sandcastle[];
  flowerStages: number[];
  cloudOffsets: number[];
  bubblesPopped: number;
  butterflyVisits: number;
  crabDiscovered: boolean;
};
type SummerWorldProps = {
  userId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
};
type DragState =
  | { kind: 'cloud'; index: number; pointerX: number; offset: number }
  | { kind: 'sand'; pointerId: number }
  | null;

const MAX_CASTLES = 10;
const DEFAULT_SUMMER: SummerState = {
  castles: [],
  flowerStages: [0, 0, 0, 0],
  cloudOffsets: [0, 0],
  bubblesPopped: 0,
  butterflyVisits: 0,
  crabDiscovered: false,
};
const DEFAULT_CLOUD_X = [265, 575];
const FLOWER_X = [65, 142, 218, 303];

function normalizeSummer(value: unknown): SummerState | null {
  if (!value || typeof value !== 'object') return null;
  const record = value as Record<string, unknown>;
  if (
    !Array.isArray(record.castles) ||
    record.castles.length > MAX_CASTLES ||
    !Array.isArray(record.flowerStages) ||
    record.flowerStages.length !== FLOWER_X.length ||
    !Array.isArray(record.cloudOffsets) ||
    record.cloudOffsets.length !== DEFAULT_CLOUD_X.length ||
    !Number.isInteger(record.bubblesPopped) ||
    !Number.isInteger(record.butterflyVisits) ||
    typeof record.crabDiscovered !== 'boolean'
  ) return null;

  const castles: Sandcastle[] = [];
  for (const candidate of record.castles) {
    if (!candidate || typeof candidate !== 'object') return null;
    const castle = candidate as Record<string, unknown>;
    if (
      typeof castle.id !== 'string' ||
      typeof castle.x !== 'number' ||
      !Number.isFinite(castle.x) ||
      castle.x < 330 ||
      castle.x > 950 ||
      !Number.isInteger(castle.levels) ||
      (castle.levels as number) < 1 ||
      (castle.levels as number) > 4
    ) return null;
    castles.push({ id: castle.id, x: castle.x, levels: castle.levels as number });
  }
  if (
    !record.flowerStages.every(stage => Number.isInteger(stage) && stage >= 0 && stage <= 3) ||
    !record.cloudOffsets.every(offset => typeof offset === 'number' && Number.isFinite(offset) && offset >= -110 && offset <= 110) ||
    (record.bubblesPopped as number) < 0 ||
    (record.butterflyVisits as number) < 0
  ) return null;

  return {
    castles,
    flowerStages: record.flowerStages as number[],
    cloudOffsets: record.cloudOffsets as number[],
    bubblesPopped: record.bubblesPopped as number,
    butterflyVisits: record.butterflyVisits as number,
    crabDiscovered: record.crabDiscovered,
  };
}

function toScenePoint(svg: SVGSVGElement, clientX: number, clientY: number) {
  const point = svg.createSVGPoint();
  point.x = clientX;
  point.y = clientY;
  const matrix = svg.getScreenCTM();
  return matrix ? point.matrixTransform(matrix.inverse()) : { x: clientX, y: clientY };
}

function SummerArtwork({
  state,
  decorative = false,
  poppedBubble = null,
  onWaterFlower,
  onPopBubble,
  onButterfly,
  onDiscoverCrab,
  onPointerDown,
  onPointerMove,
  onPointerUp,
  onMoveCloud,
  onAddSand,
}: {
  state: SummerState;
  decorative?: boolean;
  poppedBubble?: number | null;
  onWaterFlower?: (index: number) => void;
  onPopBubble?: (index: number) => void;
  onButterfly?: () => void;
  onDiscoverCrab?: () => void;
  onPointerDown?: (event: PointerEvent<SVGSVGElement>) => void;
  onPointerMove?: (event: PointerEvent<SVGSVGElement>) => void;
  onPointerUp?: (event: PointerEvent<SVGSVGElement>) => void;
  onMoveCloud?: (index: number, amount: number) => void;
  onAddSand?: () => void;
}) {
  const id = `summer-${useId().replace(/:/g, '')}`;
  const interactive = !decorative;

  return (
    <svg
      className={`summer-scene${decorative ? ' summer-scene--ambient' : ''}`}
      viewBox="0 0 1000 620"
      preserveAspectRatio={decorative ? 'xMidYMid slice' : 'xMidYMid meet'}
      role={decorative ? undefined : 'group'}
      aria-label={decorative ? undefined : 'Interactive sunny summer playground'}
      aria-hidden={decorative || undefined}
      focusable="false"
      data-testid={decorative ? 'summer-world-backdrop' : 'summer-playground-scene'}
      onPointerDown={interactive ? onPointerDown : undefined}
      onPointerMove={interactive ? onPointerMove : undefined}
      onPointerUp={interactive ? onPointerUp : undefined}
      onPointerCancel={interactive ? onPointerUp : undefined}
    >
      <defs>
        <linearGradient id={`${id}-sky`} x2="0" y2="1">
          <stop stopColor="#73d4f4" />
          <stop offset="1" stopColor="#d9f4f4" />
        </linearGradient>
        <linearGradient id={`${id}-water`} x2="0" y2="1">
          <stop stopColor="#36b8d5" />
          <stop offset="1" stopColor="#137eaa" />
        </linearGradient>
        <linearGradient id={`${id}-sand`} x2="0" y2="1">
          <stop stopColor="#ffe39b" />
          <stop offset="1" stopColor="#f4ba65" />
        </linearGradient>
        <filter id={`${id}-sun-glow`} x="-60%" y="-60%" width="220%" height="220%">
          <feGaussianBlur stdDeviation="13" />
        </filter>
      </defs>

      <rect width="1000" height="620" fill={`url(#${id}-sky)`} />
      <circle cx="835" cy="104" r="96" fill="#ffe176" opacity=".34" filter={`url(#${id}-sun-glow)`} />
      <g className="summer-sun">
        <circle cx="835" cy="104" r="48" fill="#ffd45c" />
        <path d="M835 34v-15m0 170v-15m70-70h15M750 104h15m120-49l11-11m-122 122l11-11m0-100l-11-11m122 122l-11-11" stroke="#ffc64b" strokeWidth="7" strokeLinecap="round" />
        <path d="M818 101q7-7 14 0m8 0q7-7 14 0m-34 17q16 16 32 0" fill="none" stroke="#af7028" strokeWidth="3.5" strokeLinecap="round" />
      </g>

      {[0, 1].map(index => (
        <g
          key={`cloud-${index}`}
          className="summer-cloud"
          transform={`translate(${DEFAULT_CLOUD_X[index] + state.cloudOffsets[index]} ${index === 0 ? 98 : 178})`}
          role={interactive ? 'button' : undefined}
          tabIndex={interactive ? 0 : undefined}
          aria-label={interactive ? `Cloud ${index + 1}; drag it or use the arrow keys to move it` : undefined}
          data-cloud-index={interactive ? index : undefined}
          data-testid={interactive ? `summer-cloud-${index + 1}` : undefined}
          onKeyDown={interactive ? event => {
            if (event.key === 'ArrowLeft') onMoveCloud?.(index, -24);
            if (event.key === 'ArrowRight') onMoveCloud?.(index, 24);
          } : undefined}
        >
          <path d="M-56 12q-19-3-17-21 2-17 23-19 8-34 38-32 27 1 32 28 24-7 36 11 12 20-7 34-48 5-105-1Z" fill="#fffdf3" />
          <path d="M-48 9q28 7 73 0m-63-25q2-12 15-15m26 3q8 6 8 15" fill="none" stroke="#c1eaf0" strokeWidth="4" strokeLinecap="round" opacity=".8" />
          {interactive && <circle cx="0" cy="0" r="64" fill="transparent" />}
        </g>
      ))}

      <path d="M0 291q138-25 264 7t257-4q139-33 251 7t228-3v95H0Z" fill="#77c997" opacity=".68" />
      <path d="M0 332q126-20 247 8t263-4q136-27 259 5t231-2v117H0Z" fill={`url(#${id}-water)`} />
      <path d="M-10 359q91-17 181 0t184 0 184 0 184 0 184 0 184 0" fill="none" stroke="#c9f5ee" strokeWidth="7" strokeLinecap="round" opacity=".83" />
      <path d="M32 403q84-15 162 0t164 0 164 0 164 0 164 0 164 0" fill="none" stroke="#9de9e6" strokeWidth="4" strokeLinecap="round" opacity=".75" />
      <path d="M0 421q164-36 343-10 163 24 303-4t354 15v198H0Z" fill={`url(#${id}-sand)`} />
      <path d="M0 422q164-36 343-10 163 24 303-4t354 15" fill="none" stroke="#e9b468" strokeWidth="8" opacity=".82" />
      <path d="M0 491q98-21 199 4 52 13 102 2v123H0Z" fill="#78c76d" />
      <path d="M0 550q102-18 205 4t96 0v67H0Z" fill="#63b95f" />
      <path d="M21 600q63-19 130-1m27-16l8 13m26-16l-2 14m-180 4l5 8" fill="none" stroke="#398b55" strokeWidth="4" strokeLinecap="round" opacity=".8" />

      <g className="summer-umbrella" transform="translate(708 454)">
        <path d="M0 14V107" stroke="#8e633b" strokeWidth="7" strokeLinecap="round" />
        <path d="M-88 15Q-73-48 0-50 73-48 89 15 49-6 0 15-43-6-88 15Z" fill="#f06456" />
        <path d="M-44-31Q-25-47 0-50V15q-21-19-44-46Zm44-19q28 3 45 19L0 15Z" fill="#ffd35c" />
        <path d="M-88 15Q-43-6 0 15 49-6 89 15" fill="none" stroke="#fff4d5" strokeWidth="5" />
      </g>
      <path d="M570 552q54-28 109 1l-17 22h-77Z" fill="#f07e68" opacity=".9" />
      <path d="M587 552q38-19 75 0" fill="none" stroke="#fff1d0" strokeWidth="5" />

      {state.castles.map(castle => (
        <g
          key={castle.id}
          transform={`translate(${castle.x} 501)`}
          className="summer-sandcastle"
          data-testid={`summer-castle-${castle.id}`}
          data-level={castle.levels}
        >
          <path d="M-42 2q-4-10 5-16l5-25q3-9 12-6l4 15 8-33q3-9 12-6l5 23 8-31q4-8 12-3l1 35 9-16q9-4 12 5l2 42q11 6 7 16Z" fill="#efb967" stroke="#d6944f" strokeWidth="4" strokeLinejoin="round" />
          <path d="M-21-26h8v9h-8zm34-13h8v9h-8zm-1 35h9v12h-9zm-32 0h9v12h-9z" fill="#b87945" opacity=".78" />
          {Array.from({ length: Math.max(0, castle.levels - 1) }, (_, index) => (
            <path key={index} d={`M${-27 + index * 6} ${-49 - index * 11}q26-7 53 0l-3 8q-23-4-47 0Z`} fill="#fff0c1" opacity=".86" />
          ))}
          <path d="M-39 1q36 7 76 0" fill="none" stroke="#fff0c1" strokeWidth="4" strokeLinecap="round" />
        </g>
      ))}

      <g
        data-sand-source={interactive ? '' : undefined}
        className={`summer-sand-scoop${interactive ? ' summer-interactive' : ''}`}
        transform="translate(113 452)"
        role={interactive ? 'button' : undefined}
        tabIndex={interactive ? 0 : undefined}
        aria-label={interactive ? 'Sand scoop. Drag it to the beach to build or stack a sandcastle.' : undefined}
        data-testid={interactive ? 'summer-sand-scoop' : undefined}
        onKeyDown={interactive ? (event: KeyboardEvent<SVGGElement>) => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            onAddSand?.();
          }
        } : undefined}
      >
        <path d="M-26 13q25-14 51 0l-7 24q-19 11-38 0Z" fill="#e8904e" stroke="#9b5b39" strokeWidth="4" strokeLinejoin="round" />
        <path d="M-15 8l-1-22q16-10 32 0l-1 22m-16-29v14" fill="none" stroke="#9b5b39" strokeWidth="5" strokeLinecap="round" />
        <path d="M-16 20q15-9 32 0" fill="none" stroke="#ffe2a2" strokeWidth="4" strokeLinecap="round" />
      </g>

      {FLOWER_X.map((x, index) => {
        const stage = state.flowerStages[index];
        return (
          <g
            key={`flower-${index}`}
            transform={`translate(${x} ${543 - stage * 7})`}
            className={`summer-flower summer-flower--${stage}`}
            role={interactive ? 'button' : undefined}
            tabIndex={interactive ? 0 : undefined}
            aria-label={interactive ? `Flower ${index + 1}, ${stage === 3 ? 'fully grown' : stage === 0 ? 'needs water' : 'growing'}. Water it to help it grow.` : undefined}
            data-testid={interactive ? `summer-flower-${index + 1}` : undefined}
            onClick={interactive ? event => {
              event.stopPropagation();
              onWaterFlower?.(index);
            } : undefined}
            onKeyDown={interactive ? event => {
              if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault();
                onWaterFlower?.(index);
              }
            } : undefined}
          >
            <path d="M0 6v39" stroke="#398b55" strokeWidth="5" strokeLinecap="round" />
            <path d="M0 27q-17-15-23-5 8 14 23 13m0-2q14-17 23-8-7 14-23 16" fill="#61ae61" stroke="#398b55" strokeWidth="3" />
            {stage > 0 && (
              <g className="summer-flower-head">
                {Array.from({ length: 5 + stage * 2 }, (_, petal) => (
                  <ellipse key={petal} cy="-10" rx="5" ry={stage > 1 ? 12 : 9} transform={`rotate(${petal * (360 / (5 + stage * 2))})`} fill={index % 2 ? '#f48898' : '#ffd056'} />
                ))}
                <circle r="6" fill="#aa7134" />
              </g>
            )}
            {stage === 0 && <path d="M-3 3q-10-14 3-17 12 5 1 17Z" fill="#7dae4c" />}
            {interactive && <circle r="29" fill="transparent" />}
          </g>
        );
      })}

      <g
        className="summer-butterfly"
        transform={`translate(${[347, 142, 218, 303, 65][state.butterflyVisits % 5]} 505)`}
        role={interactive ? 'button' : undefined}
        tabIndex={interactive ? 0 : undefined}
        aria-label={interactive ? 'Butterfly; send it flying between the flowers' : undefined}
        data-testid={interactive ? 'summer-butterfly' : undefined}
        onClick={interactive ? onButterfly : undefined}
        onKeyDown={interactive ? event => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            onButterfly?.();
          }
        } : undefined}
      >
        <path d="M0 0q-17-26-29-9-5 14 24 16m6-7q13-25 26-11 7 14-20 20" fill="#f8a653" stroke="#91592f" strokeWidth="3" />
        <path d="M0-2v15" stroke="#604333" strokeWidth="4" strokeLinecap="round" />
        {interactive && <circle r="30" fill="transparent" />}
      </g>

      {Array.from({ length: 4 }, (_, index) => {
        const x = 420 + index * 98 + (state.bubblesPopped * (index + 2) * 31) % 70;
        const y = 321 + (index * 37) % 68;
        return (
          <g
            key={`bubble-${index}`}
            className={`summer-bubble${poppedBubble === index ? ' summer-bubble--pop' : ''}`}
            transform={`translate(${x} ${y})`}
            role={interactive ? 'button' : undefined}
            tabIndex={interactive ? 0 : undefined}
            aria-label={interactive ? 'Pop floating bubble' : undefined}
            data-testid={interactive ? `summer-bubble-${index}` : undefined}
            onClick={interactive ? event => {
              event.stopPropagation();
              onPopBubble?.(index);
            } : undefined}
            onKeyDown={interactive ? event => {
              if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault();
                onPopBubble?.(index);
              }
            } : undefined}
          >
            <circle r={18 + (index % 2) * 6} fill="#e2fcff" fillOpacity=".55" stroke="#fff" strokeWidth="3" />
            <path d="M-8-7q5-7 12-3" fill="none" stroke="#fff" strokeWidth="3" strokeLinecap="round" />
            {interactive && <circle r="32" fill="transparent" />}
          </g>
        );
      })}

      <g
        className={`summer-crab${state.crabDiscovered ? ' summer-crab--scuttle' : ''}`}
        transform="translate(906 497)"
        role={interactive ? 'button' : undefined}
        tabIndex={interactive ? 0 : undefined}
        aria-label={interactive ? 'Discover the little beach crab' : undefined}
        data-testid={interactive ? 'summer-crab' : undefined}
        onClick={interactive ? onDiscoverCrab : undefined}
        onKeyDown={interactive ? event => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            onDiscoverCrab?.();
          }
        } : undefined}
      >
        <path d="M-23 7q-20-19-13-29m57 29q20-19 13-29m-65 41l-15 10m24-6l-12 14m45-18l15 10m-24-6l12 14" fill="none" stroke="#a7493a" strokeWidth="5" strokeLinecap="round" />
        <ellipse cy="2" rx="27" ry="19" fill="#f2765f" />
        <path d="M-11-7v-11m22 11v-11" stroke="#a7493a" strokeWidth="4" strokeLinecap="round" />
        <circle cx="-11" cy="-18" r="6" fill="#fff" /><circle cx="11" cy="-18" r="6" fill="#fff" />
        <circle cx="-10" cy="-18" r="2" fill="#543d38" /><circle cx="12" cy="-18" r="2" fill="#543d38" />
        {interactive && <ellipse cy="0" rx="43" ry="37" fill="transparent" />}
      </g>
      {interactive && state.crabDiscovered && (
        <g className="summer-crab-surprise" transform="translate(850 524)" aria-hidden="true">
          <path d="M0 0q12-21 25 0-13 18-25 0Z" fill="#fff5df" stroke="#ca9665" strokeWidth="3" />
          <circle cx="13" cy="-2" r="4" fill="#4fc6c3" />
        </g>
      )}
      {!decorative && onAddSand && (
        <g className="summer-sand-drop-hint" transform="translate(450 603)" aria-hidden="true">
          <path d="M0-5v12m-5-5l5 5 5-5" fill="none" stroke="#a8763c" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
        </g>
      )}
    </svg>
  );
}

export function SummerWorldBackdrop() {
  return (
    <div className="summer-world-backdrop" aria-hidden="true">
      <SummerArtwork state={DEFAULT_SUMMER} decorative />
    </div>
  );
}

export function SummerWorld({ userId, open, onOpenChange }: SummerWorldProps) {
  const { state, setState, storageError } = useSeasonalWorldState(
    userId,
    'summer-playground',
    DEFAULT_SUMMER,
    normalizeSummer,
  );
  const [status, setStatus] = useState('Drag the sand scoop onto the beach. Tap bubbles and water flowers.');
  const [cloudPreview, setCloudPreview] = useState<{ index: number; offset: number } | null>(null);
  const [poppedBubble, setPoppedBubble] = useState<number | null>(null);
  const drag = useRef<DragState>(null);
  const castleId = useRef(0);
  const sceneId = useId();

  const addSand = (x = 465) => {
    const nearest = state.castles.find(castle => Math.abs(castle.x - x) < 58);
    if (state.castles.length >= MAX_CASTLES && (!nearest || nearest.levels >= 4)) {
      setStatus('Your beach is full of sandcastles. Reset the playground to make more.');
      return;
    }
    setState(current => {
      const nearest = current.castles.find(castle => Math.abs(castle.x - x) < 58);
      if (nearest && nearest.levels < 4) {
        return {
          ...current,
          castles: current.castles.map(castle =>
            castle.id === nearest.id ? { ...castle, levels: castle.levels + 1 } : castle,
          ),
        };
      }
      castleId.current += 1;
      return {
        ...current,
        castles: [...current.castles, { id: `castle-${Date.now()}-${castleId.current}`, x, levels: 1 }],
      };
    });
    setStatus('A new layer of sand settles into place.');
  };

  const handlePointerDown = (event: PointerEvent<SVGSVGElement>) => {
    const target = event.target as Element;
    const cloud = target.closest<SVGGElement>('[data-cloud-index]');
    if (cloud) {
      const index = Number(cloud.dataset.cloudIndex);
      const point = toScenePoint(event.currentTarget, event.clientX, event.clientY);
      drag.current = { kind: 'cloud', index, pointerX: point.x, offset: state.cloudOffsets[index] };
      setCloudPreview({ index, offset: state.cloudOffsets[index] });
      event.currentTarget.setPointerCapture(event.pointerId);
      event.preventDefault();
      return;
    }
    if (target.closest('[data-sand-source]')) {
      drag.current = { kind: 'sand', pointerId: event.pointerId };
      event.currentTarget.setPointerCapture(event.pointerId);
      event.preventDefault();
      setStatus('Sand in hand — drop it on the beach or on a castle to stack it.');
    }
  };

  const handlePointerMove = (event: PointerEvent<SVGSVGElement>) => {
    const active = drag.current;
    if (!active || active.kind !== 'cloud') return;
    const point = toScenePoint(event.currentTarget, event.clientX, event.clientY);
    const offset = Math.max(-110, Math.min(110, active.offset + point.x - active.pointerX));
    setCloudPreview({ index: active.index, offset });
  };

  const handlePointerUp = (event: PointerEvent<SVGSVGElement>) => {
    const active = drag.current;
    if (!active) return;
    if (active.kind === 'sand' && active.pointerId === event.pointerId) {
      const point = toScenePoint(event.currentTarget, event.clientX, event.clientY);
      if (point.y >= 420 && point.x >= 320 && point.x <= 960) {
        addSand(point.x);
      } else {
        setStatus('Drop the sand scoop on the open beach to build a castle.');
      }
    } else if (active.kind === 'cloud') {
      if (cloudPreview) {
        setState(current => ({
          ...current,
          cloudOffsets: current.cloudOffsets.map((offset, index) => index === cloudPreview.index ? cloudPreview.offset : offset),
        }));
      }
      setCloudPreview(null);
      setStatus('The cloud drifts along with the breeze.');
    }
    drag.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  };

  const handleWaterFlower = (index: number) => {
    setState(current => ({
      ...current,
      flowerStages: current.flowerStages.map((stage, flowerIndex) =>
        flowerIndex === index ? Math.min(3, stage + 1) : stage,
      ),
    }));
    setStatus('A little splash helps the flower grow.');
  };

  const moveCloud = (index: number, amount: number) => {
    setState(current => ({
      ...current,
      cloudOffsets: current.cloudOffsets.map((offset, cloudIndex) =>
        cloudIndex === index ? Math.max(-110, Math.min(110, offset + amount)) : offset,
      ),
    }));
    setStatus('The cloud drifts along with the breeze.');
  };

  const handleSceneKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape' && drag.current) {
      drag.current = null;
      setStatus('Playground action cancelled.');
    }
  };

  const reset = () => {
    setState(DEFAULT_SUMMER);
    setCloudPreview(null);
    setPoppedBubble(null);
    setStatus('The playground is ready for a fresh sunny day.');
  };

  useEffect(() => {
    if (poppedBubble === null) return;
    const timeout = window.setTimeout(() => setPoppedBubble(null), 420);
    return () => window.clearTimeout(timeout);
  }, [poppedBubble, state.bubblesPopped]);

  const displayedState = cloudPreview
    ? {
        ...state,
        cloudOffsets: state.cloudOffsets.map((offset, index) =>
          index === cloudPreview.index ? cloudPreview.offset : offset,
        ),
      }
    : state;

  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="spring-world-overlay summer-world-overlay" />
        <DialogPrimitive.Content
          aria-describedby={`${sceneId}-description`}
          className="spring-world-dialog summer-world-dialog"
          data-testid="summer-world-dialog"
          onKeyDown={handleSceneKeyDown}
        >
          <div className="spring-world-dialog__heading">
            <div>
              <DialogPrimitive.Title className="spring-world-dialog__title">The sunny playground</DialogPrimitive.Title>
              <DialogPrimitive.Description id={`${sceneId}-description`} className="spring-world-dialog__description">
                A bright little beach to build, water, pop and explore. Your discoveries are saved for this planner.
              </DialogPrimitive.Description>
            </div>
            <DialogPrimitive.Close className="spring-world-close" aria-label="Close the summer playground">
              <X size={18} aria-hidden="true" />
            </DialogPrimitive.Close>
          </div>

          <div className="spring-world-paper summer-world-scene-frame">
            <SummerArtwork
              state={displayedState}
              poppedBubble={poppedBubble}
              onWaterFlower={handleWaterFlower}
              onPopBubble={index => {
                setPoppedBubble(index);
                setState(current => ({ ...current, bubblesPopped: current.bubblesPopped + 1 }));
                setStatus('Pop! Another bubble floats by.');
              }}
              onButterfly={() => {
                setState(current => ({ ...current, butterflyVisits: current.butterflyVisits + 1 }));
                setStatus('The butterfly flutters over to the flowers.');
              }}
              onDiscoverCrab={() => {
                setState(current => ({ ...current, crabDiscovered: true }));
                setStatus('A curious little crab scuttles away and leaves a tiny shell behind.');
              }}
              onMoveCloud={moveCloud}
              onAddSand={() => addSand()}
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
            />
            <p className="spring-world-paper__caption">
              <Waves size={14} aria-hidden="true" /> Drag a cloud or scoop of sand; use Tab and Enter to explore by keyboard.
            </p>
          </div>

          <div className="spring-world-tools">
            <div className="spring-world-tools__actions">
              <button type="button" className="button button-outline" onClick={() => addSand()} data-testid="summer-add-sand">
                <Shovel size={15} aria-hidden="true" /> Add sand
              </button>
              <span className="spring-world-tools__count" data-testid="summer-castle-count">
                {state.castles.length}/{MAX_CASTLES} sandcastles · {state.bubblesPopped} bubbles popped
              </span>
            </div>
            <button type="button" className="button button-ghost" onClick={reset} data-testid="summer-reset-world">
              <RotateCcw size={14} aria-hidden="true" /> Reset playground
            </button>
          </div>
          <p className="spring-world-status" role="status" aria-live="polite" data-testid="summer-world-status">
            {storageError ?? status}
          </p>
          {state.butterflyVisits > 0 && (
            <span className="sr-only" data-testid="summer-butterfly-visits">{state.butterflyVisits}</span>
          )}
          {state.crabDiscovered && (
            <span className="sr-only" data-testid="summer-crab-discovered">Found a shell</span>
          )}
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

export default function SummerWorldFeature(props: SummerWorldProps) {
  return (
    <>
      <SummerWorldBackdrop />
      <SummerWorld {...props} />
    </>
  );
}
