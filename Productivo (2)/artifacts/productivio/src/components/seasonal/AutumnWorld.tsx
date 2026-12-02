import { useId, useState, type KeyboardEvent, type PointerEvent } from 'react';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { Leaf, RotateCcw, Shovel, X } from 'lucide-react';
import { useSeasonalWorldState } from '@/lib/seasonal-world-state';

type LeafPile = { id: string; x: number; leaves: number };
type Tree = { id: string; x: number; growth: number };
type AutumnState = {
  leaves: number;
  piles: LeafPile[];
  trees: Tree[];
  seeds: number;
  leafCycle: number;
  squirrelFound: boolean;
  mushroomFound: boolean;
};
type AutumnWorldProps = {
  userId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
};
type RakeDrag = { pointerId: number; x: number; y: number } | null;

const MAX_PILES = 16;
const MAX_TREES = 10;
const DEFAULT_AUTUMN: AutumnState = {
  leaves: 6,
  piles: [],
  trees: [
    { id: 'tree-1', x: 220, growth: 3 },
    { id: 'tree-2', x: 795, growth: 2 },
  ],
  seeds: 1,
  leafCycle: 0,
  squirrelFound: false,
  mushroomFound: false,
};
const LEAF_X = [118, 338, 575, 875];

function normalizeAutumn(value: unknown): AutumnState | null {
  if (!value || typeof value !== 'object') return null;
  const record = value as Record<string, unknown>;
  if (
    !Number.isInteger(record.leaves) ||
    (record.leaves as number) < 0 ||
    (record.leaves as number) > 999 ||
    !Array.isArray(record.piles) ||
    record.piles.length > MAX_PILES ||
    !Array.isArray(record.trees) ||
    record.trees.length > MAX_TREES ||
    !Number.isInteger(record.seeds) ||
    (record.seeds as number) < 0 ||
    (record.seeds as number) > 99 ||
    !Number.isInteger(record.leafCycle) ||
    (record.leafCycle as number) < 0 ||
    (record.leafCycle as number) > 1_000_000 ||
    typeof record.squirrelFound !== 'boolean' ||
    typeof record.mushroomFound !== 'boolean'
  ) return null;

  const piles: LeafPile[] = [];
  for (const candidate of record.piles) {
    if (!candidate || typeof candidate !== 'object') return null;
    const pile = candidate as Record<string, unknown>;
    if (
      typeof pile.id !== 'string' ||
      typeof pile.x !== 'number' ||
      !Number.isFinite(pile.x) ||
      pile.x < 80 ||
      pile.x > 920 ||
      !Number.isInteger(pile.leaves) ||
      (pile.leaves as number) < 1 ||
      (pile.leaves as number) > 30
    ) return null;
    piles.push({ id: pile.id, x: pile.x, leaves: pile.leaves as number });
  }

  const trees: Tree[] = [];
  for (const candidate of record.trees) {
    if (!candidate || typeof candidate !== 'object') return null;
    const tree = candidate as Record<string, unknown>;
    if (
      typeof tree.id !== 'string' ||
      typeof tree.x !== 'number' ||
      !Number.isFinite(tree.x) ||
      tree.x < 80 ||
      tree.x > 920 ||
      !Number.isInteger(tree.growth) ||
      (tree.growth as number) < 1 ||
      (tree.growth as number) > 4
    ) return null;
    trees.push({ id: tree.id, x: tree.x, growth: tree.growth as number });
  }
  return {
    leaves: record.leaves as number,
    piles,
    trees,
    seeds: record.seeds as number,
    leafCycle: record.leafCycle as number,
    squirrelFound: record.squirrelFound,
    mushroomFound: record.mushroomFound,
  };
}

function scenePoint(svg: SVGSVGElement, clientX: number, clientY: number) {
  const point = svg.createSVGPoint();
  point.x = clientX;
  point.y = clientY;
  const matrix = svg.getScreenCTM();
  return matrix ? point.matrixTransform(matrix.inverse()) : { x: clientX, y: clientY };
}

function AutumnArtwork({
  state,
  decorative = false,
  rakePosition,
  onCollect,
  onScatter,
  onPlant,
  onGrow,
  onDiscoverSquirrel,
  onDiscoverMushroom,
  onRakeStart,
  onRakeMove,
  onRakeEnd,
}: {
  state: AutumnState;
  decorative?: boolean;
  rakePosition?: { x: number; y: number };
  onCollect?: (index: number) => void;
  onScatter?: (id: string) => void;
  onPlant?: (x: number) => void;
  onGrow?: (id: string) => void;
  onDiscoverSquirrel?: () => void;
  onDiscoverMushroom?: () => void;
  onRakeStart?: (event: PointerEvent<SVGSVGElement>) => void;
  onRakeMove?: (event: PointerEvent<SVGSVGElement>) => void;
  onRakeEnd?: (event: PointerEvent<SVGSVGElement>) => void;
}) {
  const id = `autumn-${useId().replace(/:/g, '')}`;
  const interactive = !decorative;

  return (
    <svg
      className={`autumn-scene${decorative ? ' autumn-scene--ambient' : ''}`}
      viewBox="0 0 1000 620"
      preserveAspectRatio={decorative ? 'xMidYMid slice' : 'xMidYMid meet'}
      role={decorative ? undefined : 'group'}
      aria-label={decorative ? undefined : 'Interactive Autumn leaf forest'}
      aria-hidden={decorative || undefined}
      focusable="false"
      data-testid={decorative ? 'autumn-world-backdrop' : 'autumn-forest-scene'}
      onPointerDown={interactive ? onRakeStart : undefined}
      onPointerMove={interactive ? onRakeMove : undefined}
      onPointerUp={interactive ? onRakeEnd : undefined}
      onPointerCancel={interactive ? onRakeEnd : undefined}
    >
      <defs>
        <linearGradient id={`${id}-sky`} x2="0" y2="1">
          <stop stopColor="#f4b77a" />
          <stop offset=".58" stopColor="#f8d69b" />
          <stop offset="1" stopColor="#f7e3b5" />
        </linearGradient>
        <linearGradient id={`${id}-path`} x2="0" y2="1">
          <stop stopColor="#c99463" />
          <stop offset="1" stopColor="#aa7550" />
        </linearGradient>
        <pattern id={`${id}-ground`} width="37" height="28" patternUnits="userSpaceOnUse">
          <path d="M5 10q8-10 15 0-7 11-15 0Zm20 13q6-8 12 0-5 8-12 0Z" fill="#c86436" opacity=".8" />
          <path d="M4 25l5-3m18-14l5-2" stroke="#e9b64d" strokeWidth="2" strokeLinecap="round" />
        </pattern>
        <filter id={`${id}-sun`} x="-60%" y="-60%" width="220%" height="220%">
          <feGaussianBlur stdDeviation="17" />
        </filter>
      </defs>
      <rect width="1000" height="620" fill={`url(#${id}-sky)`} />
      <circle cx="850" cy="106" r="95" fill="#ffe4a0" opacity=".36" filter={`url(#${id}-sun)`} />
      <circle cx="850" cy="106" r="43" fill="#ffd47a" />
      <path d="M0 315q126-77 263-2 131-74 269-4 144-81 278-4 105-49 190 6v108H0Z" fill="#b8794c" />
      <path d="M0 348q140-58 268 6 126-63 264-7 143-54 272 5 103-45 196-2v113H0Z" fill="#8f674b" />
      <path d="M0 407q158-46 314-2 137 39 273-3 181-49 413 6v212H0Z" fill="#b78558" />
      <path d="M0 407q158-46 314-2 137 39 273-3 181-49 413 6v212H0Z" fill={`url(#${id}-ground)`} opacity=".82" />
      <path d="M443 620q52-100 35-179-23-98 8-142 15 100 48 146 40 56 93 175Z" fill={`url(#${id}-path)`} opacity=".94" />
      <path d="M480 620q33-87 20-162m35 162q6-68-8-112m72 112q-19-83-56-127" fill="none" stroke="#e5c08b" strokeWidth="5" strokeLinecap="round" opacity=".72" />

      <g className="autumn-sunbeam" opacity=".32">
        <path d="M835 135l-250 278h75l211-236Zm39 3L722 416h42l143-254Z" fill="#fff1c8" />
      </g>
      {state.trees.map((tree, index) => {
        const crownRadius = 45 + tree.growth * 13;
        const colors = index % 2 ? ['#d76037', '#e7863d', '#a94632'] : ['#d88b35', '#e2ad45', '#b95337'];
        return (
          <g
            key={tree.id}
            className={`autumn-tree${decorative ? ' autumn-tree--ambient' : ''}`}
            transform={`translate(${tree.x} ${365 - tree.growth * 5})`}
            role={interactive ? 'button' : undefined}
            tabIndex={interactive ? 0 : undefined}
            aria-label={interactive ? `Tree ${index + 1}, growth ${tree.growth} of 4. Click to nurture it.` : undefined}
            data-testid={interactive ? `autumn-tree-${tree.id}` : undefined}
            onClick={interactive ? event => {
              event.stopPropagation();
              onGrow?.(tree.id);
            } : undefined}
            onKeyDown={interactive ? event => {
              if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault();
                onGrow?.(tree.id);
              }
            } : undefined}
          >
            <path d="M-12 74q17-104-4-181l42-4q-3 102 20 185Z" fill="#76503a" stroke="#603f30" strokeWidth="8" strokeLinejoin="round" />
            <path d="M7 1q-48-45-72-75m96 67q36-44 66-59M0-51q-5-45-29-68" fill="none" stroke="#76503a" strokeWidth="11" strokeLinecap="round" />
            <path d={`M-${crownRadius} -108q-22-49 27-66 16-48 62-29 36-39 76-5 49-9 58 38 48 27 12 67-28 44-105 34-80 22-130-39Z`} fill={colors[0]} stroke="#895036" strokeWidth="8" strokeLinejoin="round" />
            <path d={`M-${crownRadius - 12} -104q14-34 51-20 21-42 56-10 42-19 57 21 41 13 16 48-49 24-107 8-47 20-73-17Z`} fill={colors[1]} opacity=".85" />
            <path d="M-41-117l18 11m43-41l17 12m41 4l21 8m-99 39l19 11m68-20l18 4" stroke="#ffd26b" strokeWidth="8" strokeLinecap="round" opacity=".86" />
            {interactive && <circle cy="-90" r={crownRadius + 40} fill="transparent" />}
          </g>
        );
      })}

      {LEAF_X.map((_, index) => {
        const y = 110 + index * 43;
        return (
          <g
            key={index}
            className={`autumn-falling-leaf autumn-falling-leaf--${index + 1}`}
            transform={`translate(${LEAF_X[(index + state.leafCycle) % LEAF_X.length]} ${y})`}
            role={interactive ? 'button' : undefined}
            tabIndex={interactive ? 0 : undefined}
            aria-label={interactive ? `Collect falling leaf ${index + 1}` : undefined}
            data-testid={interactive ? `autumn-falling-leaf-${index + 1}` : undefined}
            onClick={interactive ? event => {
              event.stopPropagation();
              onCollect?.(index);
            } : undefined}
            onKeyDown={interactive ? event => {
              if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault();
                onCollect?.(index);
              }
            } : undefined}
          >
            <g className="autumn-falling-leaf__motion" transform={`rotate(${index * 37 + state.leafCycle * 13})`}>
              <path d="M0-20q-6 10-17 10 5 9 2 17 10-4 15 3 6-7 16-3-3-9 2-17Q6-10 0-20Zm0 10v19" fill={index % 2 ? '#c74734' : '#e5a331'} stroke="#89442f" strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" />
            </g>
            {interactive && <circle r="29" fill="transparent" />}
          </g>
        );
      })}

      {state.piles.map(pile => (
        <g
          key={pile.id}
          className="autumn-leaf-pile"
          transform={`translate(${pile.x} 490)`}
          role={interactive ? 'button' : undefined}
          tabIndex={interactive ? 0 : undefined}
          aria-label={interactive ? `Leaf pile with ${pile.leaves} leaves. Click to scatter.` : undefined}
          data-testid={`autumn-leaf-pile-${pile.id}`}
          onClick={interactive ? event => {
            event.stopPropagation();
            onScatter?.(pile.id);
          } : undefined}
          onKeyDown={interactive ? event => {
            if (event.key === 'Enter' || event.key === ' ') {
              event.preventDefault();
              onScatter?.(pile.id);
            }
          } : undefined}
        >
          <path d={`M-${26 + pile.leaves * 2} 7q12-${20 + pile.leaves} 28-17 17-11 38 0 17 9 28 17-27 4-47 8-23 4-47-8Z`} fill="#cd6b35" stroke="#934c32" strokeWidth="4" strokeLinejoin="round" />
          <path d="M-35 5q16-10 34-7m0 7q18-13 39-2m-30 6q14-9 29-3" fill="none" stroke="#e9ad45" strokeWidth="4" strokeLinecap="round" />
          <text y="31" textAnchor="middle" fill="#fff2d6" fontSize="16" fontWeight="700">{pile.leaves}</text>
          {interactive && <ellipse cy="5" rx="66" ry="36" fill="transparent" />}
        </g>
      ))}

      <path
        d="M0 562q154-31 305-5t277 1q194-28 418 5v57H0Z"
        fill="transparent"
        role={interactive ? 'button' : undefined}
        tabIndex={interactive ? 0 : undefined}
        aria-label={interactive ? 'Forest floor. Click to place a leaf pile or plant a seed.' : undefined}
        data-testid={interactive ? 'autumn-forest-floor' : undefined}
        onClick={interactive ? event => {
          const svg = event.currentTarget.ownerSVGElement;
          if (!svg) return;
          const point = scenePoint(svg, event.clientX, event.clientY);
          onPlant?.(point.x);
        } : undefined}
        onKeyDown={interactive ? event => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            onPlant?.(500);
          }
        } : undefined}
      />

      <g
        className={`autumn-mushroom${state.mushroomFound ? ' autumn-mushroom--found' : ''}`}
        transform="translate(112 539)"
        role={interactive ? 'button' : undefined}
        tabIndex={interactive ? 0 : undefined}
        aria-label={interactive ? 'Discover the spotted woodland mushroom' : undefined}
        data-testid={interactive ? 'autumn-mushroom' : undefined}
        onClick={interactive ? onDiscoverMushroom : undefined}
        onKeyDown={interactive ? event => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            onDiscoverMushroom?.();
          }
        } : undefined}
      >
        <path d="M-6 5q-5-19 0-22h13q5 3 0 22Z" fill="#f3e3bb" stroke="#71503a" strokeWidth="3" />
        <path d="M-29-7q3-25 28-26 27 1 30 26-28 8-58 0Z" fill="#c64d39" stroke="#783e30" strokeWidth="4" />
        <circle cx="-11" cy="-19" r="4" fill="#fff0d3" /><circle cx="9" cy="-23" r="5" fill="#fff0d3" />
        {interactive && <circle r="42" fill="transparent" />}
      </g>
      {interactive && state.mushroomFound && (
        <path className="autumn-mushroom-sparkle" d="M156 506l5 13 13 4-13 5-5 13-5-13-13-5 13-4Z" fill="#ffe27b" aria-hidden="true" />
      )}

      <g
        className={`autumn-squirrel${state.squirrelFound ? ' autumn-squirrel--found' : ''}`}
        transform="translate(900 474)"
        role={interactive ? 'button' : undefined}
        tabIndex={interactive ? 0 : undefined}
        aria-label={interactive ? 'Say hello to the woodland squirrel' : undefined}
        data-testid={interactive ? 'autumn-squirrel' : undefined}
        onClick={interactive ? onDiscoverSquirrel : undefined}
        onKeyDown={interactive ? event => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            onDiscoverSquirrel?.();
          }
        } : undefined}
      >
        <path d="M-8 7q-51-27-33-61 16-26 35 6 12 22-2 55Z" fill="#aa6238" stroke="#70412f" strokeWidth="5" />
        <ellipse cy="10" rx="30" ry="23" fill="#bd7745" stroke="#70412f" strokeWidth="4" />
        <circle cx="22" cy="-4" r="18" fill="#c7814b" stroke="#70412f" strokeWidth="4" />
        <path d="M9-17l2-18 17 13m-2 8l5 3" fill="#c7814b" stroke="#70412f" strokeWidth="4" strokeLinejoin="round" />
        <circle cx="27" cy="-8" r="2.5" fill="#372d29" />
        <path d="M-5 31q15 9 29 1m-47 1l-6 10m18-5l-2 11" fill="none" stroke="#70412f" strokeWidth="4" strokeLinecap="round" />
        {interactive && <ellipse cy="4" rx="55" ry="58" fill="transparent" />}
      </g>
      {interactive && state.squirrelFound && (
        <g className="autumn-acorn-surprise" transform="translate(824 516)" aria-hidden="true">
          <path d="M0-4q14-19 28-4-2 23-14 29Q0 14 0-4Z" fill="#9d6438" stroke="#70412f" strokeWidth="3" />
          <path d="M-2-3q15-9 31-2l-5-10q-12-8-23 2Z" fill="#cf8b45" stroke="#70412f" strokeWidth="3" />
        </g>
      )}
      {!decorative && (
        <g
          className="autumn-rake"
          transform={`translate(${rakePosition?.x ?? 510} ${rakePosition?.y ?? 547})`}
          role="button"
          tabIndex={0}
          aria-label="Rake. Drag it through a leaf pile to scatter leaves."
          data-testid="autumn-rake"
          data-rake-source
          onKeyDown={(event: KeyboardEvent<SVGGElement>) => {
            if (event.key === 'Enter' || event.key === ' ') onScatter?.(state.piles[0]?.id ?? '');
          }}
        >
          <path d="M0 0l-23 43" stroke="#795333" strokeWidth="7" strokeLinecap="round" />
          <path d="M-33 42l22 10m-18-17l25 10m-18-17l25 10m-18-17l25 10" stroke="#7d5136" strokeWidth="4" strokeLinecap="round" />
        </g>
      )}
    </svg>
  );
}

export function AutumnWorldBackdrop() {
  return (
    <div className="autumn-world-backdrop" aria-hidden="true">
      <AutumnArtwork state={DEFAULT_AUTUMN} decorative />
    </div>
  );
}

export function AutumnWorld({ userId, open, onOpenChange }: AutumnWorldProps) {
  const { state, setState, storageError } = useSeasonalWorldState(
    userId,
    'autumn-forest',
    DEFAULT_AUTUMN,
    normalizeAutumn,
  );
  const [mode, setMode] = useState<'piles' | 'plant'>('piles');
  const [rakeDrag, setRakeDrag] = useState<RakeDrag>(null);
  const [status, setStatus] = useState('Collect falling leaves, make piles, or plant the squirrel’s acorns.');
  const id = useId();

  const collectLeaf = () => {
    setState(current => ({
      ...current,
      leaves: Math.min(999, current.leaves + 1),
      leafCycle: current.leafCycle + 1,
    }));
    setStatus(`You caught a leaf on the breeze. ${state.leaves + 1} leaves ready for a pile.`);
  };

  const plantOrPile = (x: number) => {
    if (mode === 'plant') {
      if (state.seeds <= 0) {
        setStatus('Discover the squirrel’s acorn to find a seed to plant.');
        return;
      }
      if (state.trees.length >= MAX_TREES) {
        setStatus('The forest is full of young trees. Help one grow instead.');
        return;
      }
      const position = Math.max(100, Math.min(900, x));
      setState(current => ({
        ...current,
        seeds: current.seeds - 1,
        trees: [...current.trees, { id: `tree-${Date.now()}`, x: position, growth: 1 }],
      }));
      setStatus('An acorn takes root. Click its sapling to help it grow.');
      setMode('piles');
      return;
    }
    if (state.leaves < 3) {
      setStatus('Collect at least 3 falling leaves to make a pile.');
      return;
    }
    if (state.piles.length >= MAX_PILES) {
      setStatus('There is no room for another pile. Scatter one with the rake first.');
      return;
    }
    const position = Math.max(90, Math.min(910, x));
    setState(current => ({
      ...current,
      leaves: current.leaves - 3,
      piles: [...current.piles, { id: `pile-${Date.now()}`, x: position, leaves: 3 }],
    }));
    setStatus('Three leaves tumble into a little pile. Click it or rake through to scatter them.');
  };

  const scatterPile = (pileId: string) => {
    if (!pileId) {
      setStatus('Make a leaf pile first, then drag the rake through it.');
      return;
    }
    const pile = state.piles.find(item => item.id === pileId);
    if (!pile) return;
    setState(current => ({
      ...current,
      leaves: Math.min(999, current.leaves + pile.leaves),
      piles: current.piles.filter(item => item.id !== pileId),
    }));
    setStatus(`The rake scatters ${pile.leaves} leaves back across the forest floor.`);
  };

  const handlePointerDown = (event: PointerEvent<SVGSVGElement>) => {
    const target = event.target as Element;
    if (!target.closest('[data-rake-source]')) return;
    const point = scenePoint(event.currentTarget, event.clientX, event.clientY);
    setRakeDrag({ pointerId: event.pointerId, x: point.x, y: point.y });
    event.currentTarget.setPointerCapture(event.pointerId);
    event.preventDefault();
    setStatus('Rake in hand — drag through a leaf pile to scatter it.');
  };

  const handlePointerMove = (event: PointerEvent<SVGSVGElement>) => {
    if (!rakeDrag) return;
    const point = scenePoint(event.currentTarget, event.clientX, event.clientY);
    setRakeDrag({ ...rakeDrag, x: point.x, y: point.y });
  };

  const handlePointerUp = (event: PointerEvent<SVGSVGElement>) => {
    if (!rakeDrag || rakeDrag.pointerId !== event.pointerId) return;
    const point = scenePoint(event.currentTarget, event.clientX, event.clientY);
    const pile = state.piles.find(item => Math.abs(item.x - point.x) < 80 && Math.abs(490 - point.y) < 75);
    if (pile) scatterPile(pile.id);
    else setStatus('Drag the rake across the middle of a leaf pile.');
    setRakeDrag(null);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  };

  const reset = () => {
    setState(DEFAULT_AUTUMN);
    setMode('piles');
    setRakeDrag(null);
    setStatus('The forest path is ready for a fresh autumn day.');
  };

  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="spring-world-overlay autumn-world-overlay" />
        <DialogPrimitive.Content
          aria-describedby={`${id}-description`}
          className="spring-world-dialog autumn-world-dialog"
          data-testid="autumn-world-dialog"
        >
          <div className="spring-world-dialog__heading">
            <div>
              <DialogPrimitive.Title className="spring-world-dialog__title">The leaf-covered forest</DialogPrimitive.Title>
              <DialogPrimitive.Description id={`${id}-description`} className="spring-world-dialog__description">
                A warm forest path full of falling leaves, tiny discoveries, and room to grow. Your forest is saved for this planner.
              </DialogPrimitive.Description>
            </div>
            <DialogPrimitive.Close className="spring-world-close" aria-label="Close the Autumn forest">
              <X size={18} aria-hidden="true" />
            </DialogPrimitive.Close>
          </div>

          <div className="spring-world-paper autumn-world-frame">
            <AutumnArtwork
              state={state}
              rakePosition={rakeDrag ? { x: rakeDrag.x, y: rakeDrag.y } : undefined}
              onCollect={collectLeaf}
              onScatter={scatterPile}
              onPlant={plantOrPile}
              onGrow={treeId => {
                setState(current => ({
                  ...current,
                  trees: current.trees.map(tree => tree.id === treeId ? { ...tree, growth: Math.min(4, tree.growth + 1) } : tree),
                }));
                setStatus('The young tree stretches toward the autumn light.');
              }}
              onDiscoverSquirrel={() => {
                setState(current => ({ ...current, squirrelFound: true, seeds: Math.min(99, current.seeds + (current.squirrelFound ? 0 : 1)) }));
                setStatus('The squirrel found an acorn for you. Choose Plant a seed, then tap the forest floor.');
              }}
              onDiscoverMushroom={() => {
                setState(current => ({ ...current, mushroomFound: true }));
                setStatus('A spotted mushroom is tucked beside the path.');
              }}
              onRakeStart={handlePointerDown}
              onRakeMove={handlePointerMove}
              onRakeEnd={handlePointerUp}
            />
            <p className="spring-world-paper__caption">
              <Leaf size={14} aria-hidden="true" /> Collect leaves, click the floor to shape a pile, or rake through one to scatter it.
            </p>
          </div>

          <div className="spring-world-tools">
            <div className="spring-world-tools__actions">
              <button
                type="button"
                className="button button-outline"
                onClick={() => {
                  setMode('piles');
                  setStatus('Click a clear spot on the path to shape a pile with 3 leaves.');
                }}
                data-testid="autumn-pile-tool"
              >
                <Leaf size={15} aria-hidden="true" /> Make a pile
              </button>
              <button
                type="button"
                className="button button-outline"
                aria-pressed={mode === 'plant'}
                onClick={() => {
                  setMode('plant');
                  setStatus(state.seeds > 0 ? 'Tap an open patch of ground to plant an acorn.' : 'Find the squirrel’s acorn before planting.');
                }}
                data-testid="autumn-plant-tool"
              >
                <Shovel size={15} aria-hidden="true" /> Plant a seed
              </button>
              <span className="spring-world-tools__count" data-testid="autumn-world-count">
                {state.leaves} leaves · {state.seeds} seeds · {state.trees.length}/{MAX_TREES} trees
              </span>
            </div>
            <button type="button" className="button button-ghost" onClick={reset} data-testid="autumn-reset-world">
              <RotateCcw size={14} aria-hidden="true" /> Reset forest
            </button>
          </div>
          <p className="spring-world-status" role="status" aria-live="polite" data-testid="autumn-world-status">
            {storageError ?? status}
          </p>
          {rakeDrag && (
            <span className="sr-only" data-testid="autumn-rake-dragging">Raking the forest floor</span>
          )}
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

export default function AutumnWorldFeature(props: AutumnWorldProps) {
  return (
    <>
      <AutumnWorldBackdrop />
      <AutumnWorld {...props} />
    </>
  );
}
