import { useEffect, useId, useRef, useState, type KeyboardEvent, type MouseEvent, type PointerEvent, type ReactNode, type Ref } from 'react';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { RotateCcw, Sprout, X } from 'lucide-react';
import { useSeasonalWorldState } from '@/lib/seasonal-world-state';

type Flower = {
  id: string;
  x: number;
  stage: number;
};

type GardenState = {
  flowers: Flower[];
  childVisits: number;
};

type SpringWorldProps = {
  userId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
};

const MAX_FLOWERS = 24;
const DEFAULT_GARDEN: GardenState = {
  flowers: [
    { id: 'flower-1', x: 225, stage: 1 },
    { id: 'flower-2', x: 390, stage: 2 },
    { id: 'flower-3', x: 685, stage: 1 },
    { id: 'flower-4', x: 840, stage: 2 },
  ],
  childVisits: 0,
};

function WateringCanIcon() {
  return (
    <svg viewBox="0 0 32 32" width="18" height="18" aria-hidden="true" focusable="false">
      <path d="M8 13q1-4 6-4h8q4 1 4 5v10H9q-4-2-2-7Z" fill="#70b8d5" stroke="#57442f" strokeWidth="2.4" strokeLinejoin="round" />
      <path d="M10 10Q7 3 14 3q5 0 5 5m6 5q5-6 8-2l-5 5m-17-1q-5-4-8 0l5 8" fill="none" stroke="#57442f" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M13 14l1 1m5-2l1 2m4 8l1 2" stroke="#f8efc7" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  );
}

function normalizeGarden(value: unknown): GardenState | null {
  if (!value || typeof value !== 'object') return null;
  const record = value as Record<string, unknown>;
  if (!Array.isArray(record.flowers)) return null;
  if (record.flowers.length > MAX_FLOWERS || !Number.isInteger(record.childVisits)) return null;

  const flowers: Flower[] = [];
  for (const candidate of record.flowers) {
    if (!candidate || typeof candidate !== 'object') return null;
    const flower = candidate as Record<string, unknown>;
    if (
      typeof flower.id !== 'string' ||
      typeof flower.x !== 'number' ||
      !Number.isFinite(flower.x) ||
      flower.x < 100 ||
      flower.x > 900 ||
      !Number.isInteger(flower.stage) ||
      (flower.stage as number) < 0 ||
      (flower.stage as number) > 3
    ) return null;
    flowers.push({ id: flower.id, x: flower.x, stage: flower.stage as number });
  }

  return {
    flowers,
    childVisits: Math.max(0, record.childVisits as number),
  };
}

function useReducedMotion() {
  const [reducedMotion, setReducedMotion] = useState(() =>
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches,
  );

  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return;
    const query = window.matchMedia('(prefers-reduced-motion: reduce)');
    const update = (event: MediaQueryListEvent) => setReducedMotion(event.matches);
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, []);

  return reducedMotion;
}

function CrayonGardenArtwork({
  garden,
  onBloom,
  onChildVisit,
  onButterflyVisit,
  waterEffect,
  draggingSeed,
  previewSeed,
  onPointerDown,
  onPointerMove,
  onPointerUp,
  onSceneClick,
  onSceneKeyDown,
  onSeedKeyDown,
  playfulChild,
  butterflyFlight,
  sceneRef,
  decorative = false,
}: {
  garden: GardenState;
  onBloom?: (id: string) => void;
  onChildVisit?: () => void;
  onButterflyVisit?: () => void;
  waterEffect?: { id: number; x: number };
  draggingSeed?: boolean;
  previewSeed?: { x: number; y: number } | null;
  onPointerDown?: (event: PointerEvent<SVGSVGElement>) => void;
  onPointerMove?: (event: PointerEvent<SVGSVGElement>) => void;
  onPointerUp?: (event: PointerEvent<SVGSVGElement>) => void;
  onSceneClick?: (event: MouseEvent<SVGSVGElement>) => void;
  onSceneKeyDown?: (event: KeyboardEvent<SVGSVGElement>) => void;
  onSeedKeyDown?: (event: KeyboardEvent<SVGGElement>) => void;
  playfulChild?: boolean;
  butterflyFlight?: number;
  sceneRef?: Ref<SVGSVGElement>;
  decorative?: boolean;
}) {
  const textureId = `crayon-${useId().replace(/:/g, '')}`;
  const interactiveProps = decorative ? {} : {
    onPointerDown,
    onPointerMove,
    onPointerUp,
    onClick: onSceneClick,
    onKeyDown: onSceneKeyDown,
  };

  return (
    <svg
      {...interactiveProps}
      ref={sceneRef}
      className={`spring-crayon-scene${draggingSeed ? ' spring-crayon-scene--dragging' : ''}`}
      viewBox="0 0 1000 620"
      preserveAspectRatio={decorative ? 'xMidYMid slice' : 'xMidYMid meet'}
      role={decorative ? undefined : 'group'}
      aria-label={decorative ? undefined : 'Interactive crayon-drawn spring garden'}
      aria-hidden={decorative ? true : undefined}
      focusable="false"
      data-testid={decorative ? 'spring-world-backdrop' : 'spring-garden-scene'}
    >
      <defs>
        <pattern id={textureId} width="27" height="23" patternUnits="userSpaceOnUse">
          <path d="M2 5l8-2M14 13l9-2M4 20l5-1" stroke="#fff9dc" strokeWidth="2" strokeLinecap="round" opacity=".42" />
          <path d="M19 3l3 1M10 15l2 1" stroke="#54412d" strokeWidth="1.4" strokeLinecap="round" opacity=".16" />
        </pattern>
        <pattern id={`${textureId}-grass`} width="31" height="24" patternUnits="userSpaceOnUse">
          <path d="M4 22l3-9m4 10l-1-7m8 7l4-11m4 11l-1-5" stroke="#216e3c" strokeWidth="2.5" strokeLinecap="round" opacity=".46" />
          <path d="M2 4l8 1m10 4l7-1" stroke="#bce270" strokeWidth="2" strokeLinecap="round" opacity=".65" />
        </pattern>
        <path id={`${textureId}-butterfly-route`} d="M0 0 C45 -78 108 -72 144 -8 S225 54 275 -12" fill="none" />
      </defs>

      <rect width="1000" height="620" fill="#79c9ee" />
      <rect width="1000" height="620" fill={`url(#${textureId})`} opacity=".55" />
      <path d="M-20 305Q120 278 240 302T500 298T760 304T1025 290" fill="none" stroke="#4aa9d6" strokeWidth="11" strokeLinecap="round" opacity=".64" />
      <path d="M-12 325Q100 310 200 327T440 323T670 328T1010 314" fill="none" stroke="#b4e8f5" strokeWidth="8" strokeLinecap="round" opacity=".8" />

      <g className="spring-sun">
        <path d="M126 82l8-29m27 36l22-21m-10 48l31-4m-49 32l24 23m-64-4l-2 30m-37-43l-28 15m10-58l-30-10m54-29L96 42" stroke="#e89c29" strokeWidth="9" strokeLinecap="round" />
        <path d="M127 76c22-3 43 14 42 39s-19 42-43 38-41-18-39-41 18-34 40-36Z" fill="#ffda54" stroke="#734620" strokeWidth="8" strokeLinejoin="round" />
        <path d="M101 104l12-3m22 1l8 4m-38 23q18 17 37 0" fill="none" stroke="#734620" strokeWidth="5" strokeLinecap="round" />
        <path d="M98 81l20 9m-19 43l18 11m20-59l12 15" stroke="#fff2a1" strokeWidth="5" strokeLinecap="round" opacity=".9" />
      </g>

      <g className="spring-cloud spring-cloud--one">
        <path d="M255 167q-18-3-18-21t20-22q5-31 34-28 23 2 28 24 24-7 32 14t-8 31q-39 4-88 2Z" fill="#fff9df" stroke="#6b523b" strokeWidth="7" strokeLinejoin="round" />
        <path d="M255 164q22 6 46 0m-21-46l4-8m33 26l12-2" stroke="#d8c998" strokeWidth="5" strokeLinecap="round" opacity=".8" />
      </g>
      <g className="spring-cloud spring-cloud--two">
        <path d="M745 134q-15-6-10-22t22-13q5-23 27-22 19 2 21 19 19-4 25 12t-8 24q-39 5-77 2Z" fill="#fff9df" stroke="#6b523b" strokeWidth="6" strokeLinejoin="round" />
        <path d="M753 130l24 3m22-27l7 6" stroke="#d8c998" strokeWidth="4" strokeLinecap="round" opacity=".8" />
      </g>

      <path
        data-grass
        d="M0 365q103-70 218-21 94-66 195-7 116-62 219-6 115-56 196 6 87-49 172 10v273H0Z"
        fill="#92d65e"
        stroke="#4c783a"
        strokeWidth="9"
        strokeLinejoin="round"
        role={decorative ? undefined : 'button'}
        tabIndex={decorative ? undefined : 0}
        aria-label={decorative ? undefined : 'Garden soil. Select a seed, then press Enter here to plant it.'}
        data-testid={decorative ? undefined : 'spring-garden-soil'}
      />
      <path d="M0 389q103-70 218-21 94-66 195-7 116-62 219-6 115-56 196 6 87-49 172 10v253H0Z" fill={`url(#${textureId}-grass)`} opacity=".82" />
      <path d="M0 513q135-41 288-17 163 25 300-3t412 9v118H0Z" fill="#73bd4f" stroke="#4c783a" strokeWidth="7" strokeLinejoin="round" />
      <path d="M0 513q135-41 288-17 163 25 300-3t412 9v118H0Z" fill={`url(#${textureId}-grass)`} opacity=".7" />

      <g className="spring-tree">
        <path d="M81 395q18-99 4-185l40-3q-2 99 30 180Z" fill="#a96c3f" stroke="#654128" strokeWidth="9" strokeLinejoin="round" />
        <path d="M105 316q-40-30-56-67m80 42q28-46 46-61m-68-42q-10-35-25-49" fill="none" stroke="#654128" strokeWidth="10" strokeLinecap="round" />
        <path d="M46 164q-13-33 16-52 3-37 41-34 17-34 52-14 40-11 48 28 36 16 19 52-25 34-84 30-56 8-92-10Z" fill="#73bf4d" stroke="#4c783a" strokeWidth="9" strokeLinejoin="round" />
        <path d="M55 153l26-18m47-34l18 20m34 22l19-9m-112 37l22 10m45-14l26 7" stroke="#c6e76b" strokeWidth="8" strokeLinecap="round" opacity=".9" />
      </g>

      <g className="spring-tree spring-tree--right">
        <path d="M882 410q10-87 1-157l35-5q-5 81 20 154Z" fill="#a96c3f" stroke="#654128" strokeWidth="8" strokeLinejoin="round" />
        <path d="M901 318q-36-27-48-54m75 41q24-34 39-48" fill="none" stroke="#654128" strokeWidth="9" strokeLinecap="round" />
        <path d="M835 186q-7-31 21-43 4-32 37-30 20-30 49-9 37-6 42 29 30 18 12 48-23 28-68 22-57 12-93-17Z" fill="#6db64b" stroke="#4c783a" strokeWidth="8" strokeLinejoin="round" />
        <path d="M853 177l22-13m26-32l16 16m35 8l17-10m-92 35l17 8m44-20l24 5" stroke="#c6e76b" strokeWidth="7" strokeLinecap="round" />
      </g>

      <path d="M0 601q140-19 282-3t275-2q180-18 443 6" fill="none" stroke="#4b783a" strokeWidth="7" strokeLinecap="round" opacity=".8" />
      {garden.flowers.map((flower, index) => (
        <g
          key={flower.id}
          className={`spring-flower spring-flower--stage-${flower.stage}`}
          transform={`translate(${flower.x} ${510 - (flower.stage * 8)})`}
          role={decorative ? undefined : 'button'}
          tabIndex={decorative ? undefined : 0}
          aria-label={decorative ? undefined : `Flower ${index + 1}, ${flower.stage === 3 ? 'fully grown' : flower.stage === 0 ? 'a seedling' : 'blooming'}. ${flower.stage < 3 ? 'Click to help it bloom.' : 'Click to enjoy it.'}`}
          onClick={decorative ? undefined : event => {
            event.stopPropagation();
            onBloom?.(flower.id);
          }}
          onKeyDown={decorative ? undefined : event => {
            if (event.key === 'Enter' || event.key === ' ') {
              event.preventDefault();
              event.stopPropagation();
              onBloom?.(flower.id);
            }
          }}
          data-testid={decorative ? undefined : `spring-flower-${flower.id}`}
        >
          <path d="M0 8q-8 26-4 68" fill="none" stroke="#39763f" strokeWidth="8" strokeLinecap="round" />
          <path d="M-2 44q-29-24-34-4 15 18 34 15m-4-1q22-25 34-12-10 19-34 21" fill="#75bd50" stroke="#39763f" strokeWidth="5" strokeLinejoin="round" />
          {flower.stage > 0 && (
            <g className="spring-petals">
              {Array.from({ length: flower.stage === 1 ? 5 : flower.stage === 2 ? 7 : 9 }, (_, petal) => (
                <path
                  key={petal}
                  d="M0-12q-16-30 0-35 17 5 0 35Z"
                  transform={`rotate(${petal * (360 / (flower.stage === 1 ? 5 : flower.stage === 2 ? 7 : 9))})`}
                  fill={index % 2 ? '#f187a7' : '#f5cb4d'}
                  stroke="#67472f"
                  strokeWidth="4"
                  strokeLinejoin="round"
                />
              ))}
              <circle r="11" fill="#e79b37" stroke="#67472f" strokeWidth="4" />
              <path d="M-4-3l2 2m4-4l2 2m-5 8l2 1" stroke="#fff0a8" strokeWidth="3" strokeLinecap="round" />
            </g>
          )}
          {flower.stage === 0 && <path d="M-3 4q-12-21 2-25 15 6 1 25Z" fill="#7ea448" stroke="#4c783a" strokeWidth="4" />}
          {!decorative && <circle r="42" fill="transparent" />}
        </g>
      ))}

      <g
        className={`spring-child${playfulChild ? ' spring-child--playful' : ''}`}
        transform="translate(520 412)"
        role={decorative ? undefined : 'button'}
        tabIndex={decorative ? undefined : 0}
        aria-label={decorative ? undefined : 'Say hello to the garden child'}
        onClick={decorative ? undefined : onChildVisit}
        onKeyDown={decorative ? undefined : event => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            onChildVisit?.();
          }
        }}
        data-testid={decorative ? undefined : 'spring-child'}
      >
        <path d="M0 14q-4 39-1 67M-1 81l-31 43-25 28M-1 81l27 44 11 30" fill="none" stroke="#533f32" strokeWidth="8" strokeLinecap="round" strokeLinejoin="round" />
        <path className="spring-child-arm" d="M-1 38q-27 13-41 28m42-28q23-18 33-44" fill="none" stroke="#533f32" strokeWidth="8" strokeLinecap="round" strokeLinejoin="round" />
        <circle cy="-4" r="20" fill="#f3c98f" stroke="#533f32" strokeWidth="7" />
        <path d="M-16-13q16-21 33-4m-25 6l1 2m13-3l1 2m-12 8q7 6 13-1" fill="none" stroke="#533f32" strokeWidth="4" strokeLinecap="round" />
        <path d="M-20 18q18 7 37-1m-28 8l-5 22m22-23l7 19" fill="none" stroke="#e36b5f" strokeWidth="8" strokeLinecap="round" />
        {!decorative && <circle cy="25" r="55" fill="transparent" />}
      </g>

      <g
        className="spring-butterfly"
        transform="translate(612 270)"
        role={decorative ? undefined : 'button'}
        tabIndex={decorative ? undefined : 0}
        aria-label={decorative ? undefined : 'Send the butterfly flying between the flowers'}
        onClick={decorative ? undefined : event => {
          event.stopPropagation();
          onButterflyVisit?.();
        }}
        onKeyDown={decorative ? undefined : event => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            event.stopPropagation();
            onButterflyVisit?.();
          }
        }}
        data-testid={decorative ? undefined : 'spring-butterfly'}
      >
        {!decorative && butterflyFlight !== undefined && butterflyFlight > 0 && (
          <animateMotion
            key={butterflyFlight}
            dur="1.7s"
            fill="freeze"
            path={butterflyFlight % 2
              ? 'M0 0 C42 -74 111 -87 155 -13 S224 40 270 -27'
              : 'M0 0 C-45 60 -120 85 -200 45 S-245 -30 -270 10'}
          />
        )}
        <path d="M0 0q-34-38-48-14-10 20 32 26-32 21-13 34 22 12 36-32Z" fill="#ee7b9d" stroke="#533f32" strokeWidth="5" strokeLinejoin="round" />
        <path d="M0 0q34-38 48-14 10 20-32 26 32 21 13 34-22 12-36-32Z" fill="#f7cf4d" stroke="#533f32" strokeWidth="5" strokeLinejoin="round" />
        <path d="M0-13v36m-2-29l-13-13m16 13l13-14" fill="none" stroke="#533f32" strokeWidth="5" strokeLinecap="round" />
        <path d="M-34-7l10 7m46-11l-9 9m-37 22l8-2m24 3l9 4" stroke="#fff6c9" strokeWidth="4" strokeLinecap="round" />
        {!decorative && <circle r="58" fill="transparent" />}
      </g>

      {!decorative && waterEffect && (
        <g key={waterEffect.id} className="spring-water-splash" aria-hidden="true">
          <g transform={`translate(${waterEffect.x} 466)`}>
            <path d="M0 0q-30-46-50-48m54 45q-4-39 12-54m-4 61q21-29 40-30" fill="none" stroke="#4ea8e4" strokeWidth="7" strokeLinecap="round" />
            <path d="M-16 8l-4 8m58-10l4 8m-31-68l1-8" stroke="#4ea8e4" strokeWidth="5" strokeLinecap="round" />
          </g>
        </g>
      )}

      {!decorative && previewSeed && (
        <g className="spring-seed-preview" transform={`translate(${previewSeed.x} ${previewSeed.y})`} aria-hidden="true">
          <ellipse rx="9" ry="15" fill="#9b6437" stroke="#5d402c" strokeWidth="4" transform="rotate(32)" />
          <path d="M0-12l5-7" stroke="#75a64f" strokeWidth="4" strokeLinecap="round" />
        </g>
      )}

      {!decorative && (
        <g
          transform="translate(914 132)"
          role="button"
          tabIndex={0}
          aria-label="Drag a seed into the soil, or press Enter and then choose a spot"
          onKeyDown={onSeedKeyDown}
          data-seed-trigger
          data-testid="spring-seed-tray"
        >
          <path d="M-36 33q-4-38 34-49 40 14 33 49-28 12-67 0Z" fill="#caa36b" stroke="#654128" strokeWidth="6" strokeLinejoin="round" />
          <ellipse cx="0" cy="3" rx="25" ry="16" fill="#85582f" stroke="#654128" strokeWidth="5" />
          <ellipse cx="-7" cy="1" rx="6" ry="10" fill="#b87936" stroke="#654128" strokeWidth="3" transform="rotate(28 -7 1)" />
          <path d="M3-6q15-9 18-18" fill="none" stroke="#77a84e" strokeWidth="5" strokeLinecap="round" />
          <circle r="39" fill="transparent" />
        </g>
      )}

      <path d="M28 590q74-8 143 1m683-6q62-10 118 1" fill="none" stroke="#4a783a" strokeWidth="7" strokeLinecap="round" />
    </svg>
  );
}

function SceneButton({
  children,
  active = false,
  onClick,
  label,
  testId,
}: {
  children: ReactNode;
  active?: boolean;
  onClick: () => void;
  label: string;
  testId: string;
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      aria-label={label}
      onClick={onClick}
      data-testid={testId}
      className={`inline-flex min-h-10 items-center justify-center gap-2 rounded-xl border px-3 text-xs font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#466b37] ${
        active
          ? 'border-[#6b8d44] bg-[#dff0b2] text-[#38552b]'
          : 'border-[#d5c59c] bg-[#fff9e5] text-[#57462f] hover:bg-[#f5eccd]'
      }`}
    >
      {children}
    </button>
  );
}

export function SpringWorldBackdrop() {
  return (
    <div className="spring-world-backdrop" aria-hidden="true">
      <CrayonGardenArtwork garden={DEFAULT_GARDEN} decorative />
    </div>
  );
}

export function SpringWorld({ userId, open, onOpenChange }: SpringWorldProps) {
  const { state: garden, setState: setGarden, storageError } = useSeasonalWorldState(
    userId,
    'spring-garden',
    DEFAULT_GARDEN,
    normalizeGarden,
  );
  const [tool, setTool] = useState<'water' | 'plant' | null>(null);
  const [status, setStatus] = useState('Click a flower to help it bloom, or choose a garden tool.');
  const [playfulChild, setPlayfulChild] = useState(false);
  const [butterflyFlight, setButterflyFlight] = useState(0);
  const [waterEffect, setWaterEffect] = useState<{ id: number; x: number } | undefined>();
  const [draggingSeed, setDraggingSeed] = useState(false);
  const [previewSeed, setPreviewSeed] = useState<{ x: number; y: number } | null>(null);
  const sceneRef = useRef<SVGSVGElement>(null);
  const dragStartRef = useRef<{ x: number; y: number } | null>(null);
  const draggedSeedRef = useRef(false);
  const childTimerRef = useRef<number | null>(null);
  const reducedMotion = useReducedMotion();
  const titleId = useId();
  const descriptionId = useId();
  const flowersRemaining = MAX_FLOWERS - garden.flowers.length;

  useEffect(() => () => {
    if (childTimerRef.current !== null) window.clearTimeout(childTimerRef.current);
  }, []);

  const plantAt = (x: number) => {
    if (flowersRemaining <= 0) {
      setStatus('Your garden is full. Reset it to make room for more flowers.');
      return;
    }
    const flower: Flower = {
      id: `flower-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      x: Math.max(100, Math.min(900, Math.round(x))),
      stage: 0,
    };
    setGarden(current => ({ ...current, flowers: [...current.flowers, flower] }));
    setTool(null);
    setStatus('A new seed is in the soil. Water it to help it grow.');
  };

  const pointInScene = (event: PointerEvent<SVGSVGElement> | MouseEvent<SVGSVGElement>) => {
    const svg = sceneRef.current;
    if (!svg) return null;
    const point = svg.createSVGPoint();
    point.x = event.clientX;
    point.y = event.clientY;
    const matrix = svg.getScreenCTM();
    if (!matrix) return null;
    const local = point.matrixTransform(matrix.inverse());
    return { x: local.x, y: local.y };
  };

  const handlePointerDown = (event: PointerEvent<SVGSVGElement>) => {
    if (!(event.target instanceof Element) || !event.target.closest('[data-seed-trigger]')) return;
    if (flowersRemaining <= 0) {
      setStatus('Your garden is full. Reset it to make room for more flowers.');
      return;
    }
    event.preventDefault();
    dragStartRef.current = { x: event.clientX, y: event.clientY };
    draggedSeedRef.current = false;
    setDraggingSeed(true);
    sceneRef.current?.setPointerCapture?.(event.pointerId);
    const point = pointInScene(event);
    if (point) setPreviewSeed(point);
  };

  const handlePointerMove = (event: PointerEvent<SVGSVGElement>) => {
    if (!dragStartRef.current) return;
    if (
      Math.abs(event.clientX - dragStartRef.current.x) > 5 ||
      Math.abs(event.clientY - dragStartRef.current.y) > 5
    ) draggedSeedRef.current = true;
    const point = pointInScene(event);
    if (point) setPreviewSeed(point);
  };

  const handlePointerUp = (event: PointerEvent<SVGSVGElement>) => {
    if (!dragStartRef.current) return;
    const point = pointInScene(event);
    if (draggedSeedRef.current && point && point.y >= 405 && point.y <= 615) {
      plantAt(point.x);
    } else if (draggedSeedRef.current) {
      setStatus('Drop the seed in the grassy garden to plant it.');
    }
    dragStartRef.current = null;
    setDraggingSeed(false);
    setPreviewSeed(null);
    sceneRef.current?.releasePointerCapture?.(event.pointerId);
  };

  const handleSceneClick = (event: MouseEvent<SVGSVGElement>) => {
    if (event.target instanceof Element && event.target.closest('[data-seed-trigger]')) {
      if (draggedSeedRef.current) {
        draggedSeedRef.current = false;
        return;
      }
      setTool(current => current === 'plant' ? null : 'plant');
      setStatus(tool === 'plant' ? 'Seed planting cancelled.' : 'Choose a patch of grass to plant your seed.');
      return;
    }
    if (tool !== 'plant' || !(event.target instanceof Element) || !event.target.closest('[data-grass]')) return;
    const point = pointInScene(event);
    if (point && point.y >= 405) plantAt(point.x);
  };

  const handleSceneKeyDown = (event: KeyboardEvent<SVGSVGElement>) => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    if (!(event.target instanceof Element) || !event.target.closest('[data-grass]')) return;
    event.preventDefault();
    if (tool === 'plant') plantAt(560);
    else setStatus('Choose Plant a seed first, then press Enter on the garden soil.');
  };

  const handleSeedKeyDown = (event: KeyboardEvent<SVGGElement>) => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    event.preventDefault();
    setTool(current => current === 'plant' ? null : 'plant');
    setStatus(tool === 'plant' ? 'Seed planting cancelled.' : 'Seed selected. Choose a patch of grass to plant it.');
  };

  const bloomFlower = (id: string) => {
    const flower = garden.flowers.find(item => item.id === id);
    if (!flower) return;
    setGarden(current => ({
      ...current,
      flowers: current.flowers.map(item => item.id === id ? { ...item, stage: Math.min(3, item.stage + 1) } : item),
    }));
    if (tool === 'water') {
      setWaterEffect(current => ({ id: (current?.id ?? 0) + 1, x: flower.x }));
      setStatus(flower.stage >= 2 ? 'That flower is full grown and happy.' : 'A little water helps the flower grow.');
    } else {
      setStatus(flower.stage >= 2 ? 'The flower is already in full bloom.' : 'The flower opened a little more.');
    }
  };

  const visitChild = () => {
    setPlayfulChild(true);
    setGarden(current => ({ ...current, childVisits: current.childVisits + 1 }));
    setStatus('The garden child waves and jumps for joy!');
    if (childTimerRef.current !== null) window.clearTimeout(childTimerRef.current);
    if (!reducedMotion) {
      childTimerRef.current = window.setTimeout(() => {
        setPlayfulChild(false);
        childTimerRef.current = null;
      }, 900);
    } else {
      setPlayfulChild(false);
    }
  };

  const resetGarden = () => {
    setGarden(DEFAULT_GARDEN);
    setTool(null);
    setStatus('The garden is back to its first blooms.');
  };

  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="spring-world-overlay" />
        <DialogPrimitive.Content
          aria-describedby={descriptionId}
          className="spring-world-dialog"
          data-testid="spring-world-dialog"
        >
          <div className="spring-world-dialog__heading">
            <div>
              <DialogPrimitive.Title id={titleId} className="spring-world-dialog__title">
                The crayon garden
              </DialogPrimitive.Title>
              <DialogPrimitive.Description id={descriptionId} className="spring-world-dialog__description">
                A little spring world to play in. Your garden is saved for this planner.
              </DialogPrimitive.Description>
            </div>
            <DialogPrimitive.Close className="spring-world-close" aria-label="Close the spring garden">
              <X size={18} aria-hidden="true" />
            </DialogPrimitive.Close>
          </div>

          <div className="spring-world-paper">
            <CrayonGardenArtwork
              garden={garden}
              onBloom={bloomFlower}
              onChildVisit={visitChild}
              onButterflyVisit={() => {
                setButterflyFlight(current => current + 1);
                setStatus('The butterfly is fluttering from flower to flower.');
              }}
              waterEffect={waterEffect}
              draggingSeed={draggingSeed}
              previewSeed={previewSeed}
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              onSceneClick={handleSceneClick}
              onSceneKeyDown={handleSceneKeyDown}
              onSeedKeyDown={handleSeedKeyDown}
              playfulChild={playfulChild}
              butterflyFlight={butterflyFlight}
              sceneRef={sceneRef}
            />
            <p className="spring-world-paper__caption">
              <Sprout size={14} aria-hidden="true" />
              Drag the seed into the grass, or select it and choose a spot.
            </p>
          </div>

          <div className="spring-world-tools">
            <div className="spring-world-tools__actions">
              <SceneButton
                active={tool === 'water'}
                onClick={() => {
                  setTool(current => current === 'water' ? null : 'water');
                  setStatus(tool === 'water' ? 'Watering can put away.' : 'Choose a flower to water.');
                }}
                label="Toggle watering can"
                testId="spring-water-tool"
              >
                <WateringCanIcon /> Water
              </SceneButton>
              <SceneButton
                active={tool === 'plant'}
                onClick={() => {
                  setTool(current => current === 'plant' ? null : 'plant');
                  setStatus(tool === 'plant' ? 'Seed planting cancelled.' : 'Choose a patch of grass to plant a seed.');
                }}
                label="Select a seed, then choose a patch of grass"
                testId="spring-plant-tool"
              >
                <Sprout size={16} aria-hidden="true" /> Plant a seed
              </SceneButton>
              <span className="spring-world-tools__count" data-testid="spring-flower-count">
                {garden.flowers.length}/{MAX_FLOWERS} flowers
              </span>
            </div>
            <SceneButton
              onClick={resetGarden}
              label="Reset the spring garden"
              testId="spring-reset-garden"
            >
              <RotateCcw size={15} aria-hidden="true" /> Reset garden
            </SceneButton>
          </div>

          <p className="spring-world-status" role="status" aria-live="polite" data-testid="spring-world-status">
            {storageError ?? status}
          </p>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

export default function SpringWorldFeature(props: SpringWorldProps) {
  return (
    <>
      <SpringWorldBackdrop />
      <SpringWorld {...props} />
    </>
  );
}
