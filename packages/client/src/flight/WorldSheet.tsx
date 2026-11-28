/**
 * The world sheet.
 *
 * Every berth's world, baked by the code the flight view uses and set out in
 * a grid, system by system. Like the hull sheet, it exists because a planet
 * cannot be judged from its shader: this is the picture, and a change to the
 * shader is judged here before it is judged anywhere else.
 *
 * Reached by URL and joins no room:
 *
 *   /?worlds=sheet
 *   /?worlds=sheet&radius=200&only=parity,hallam
 *   /?worlds=sheet&backdrop=1
 *
 * With `backdrop=1` it shows each region's sky instead: the nebula, the
 * stars and the motes as the flight view composes them, at rest. With `fx=1`
 * it plays each effect recipe and shows it at several moments of its life,
 * side by side, since an explosion cannot be judged from one frame of it.
 *
 * `radius` is the disc's radius in CSS pixels. In flight a berth's disc is
 * its data radius times three at the camera's resting zoom, so between 225
 * and 375; the sheet's default is smaller so that they all fit a screen.
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import { autoDetectRenderer, Container, Rectangle, Sprite, type Renderer } from 'pixi.js';
import { content } from '@marque/shared';

import { createBackdrop } from './backdrop.ts';
import { PX_PER_UNIT } from './camera.ts';
import { Effects } from './effects.ts';
import { sceneLightOf } from './hull/hullArt.ts';
import { palette } from './palette.ts';
import { bakeWorld, worldLook } from './world/world.ts';
import './hullSheet.css';

interface Cell {
  readonly key: string;
  readonly title: string;
  readonly detail: string;
  readonly canvas: HTMLCanvasElement;
}

export function WorldSheet(): React.JSX.Element {
  const { radius, only, skies, fx } = useMemo(() => {
    const params = new URLSearchParams(window.location.search);
    return {
      radius: Math.max(40, Math.min(420, Number(params.get('radius') ?? '120') || 120)),
      only: (params.get('only') ?? '').split(',').map((id) => id.trim()).filter((id) => id !== ''),
      skies: params.get('backdrop') !== null,
      fx: params.get('fx') !== null,
    };
  }, []);

  const [cells, setCells] = useState<readonly Cell[]>([]);
  const [failure, setFailure] = useState<string | undefined>(undefined);
  const built = useRef(false);

  useEffect(() => {
    if (built.current) return;
    built.current = true;

    let renderer: Renderer | undefined;
    void (async () => {
      try {
        const { systems } = content();
        const density = window.devicePixelRatio || 1;
        renderer = await autoDetectRenderer({
          preference: 'webgl',
          antialias: false,
          backgroundAlpha: 0,
          width: 16,
          height: 16,
        });

        const made: Cell[] = [];
        if (skies) {
          // One sky a region, from the first system in it, at two camera
          // positions so the parallax between the layers can be seen.
          const seen = new Set<string>();
          for (const system of systems.values()) {
            if (seen.has(system.region)) continue;
            seen.add(system.region);
            for (const [label, x, vx] of [['at rest', 0, 0], ['under way', 2600, 640]] as const) {
              const backdrop = createBackdrop(renderer, system.region, system.id);
              const width = 1360;
              const height = 520;
              backdrop.update(x, x * 0.4, 1, width, height, vx, vx * 0.4);
              const canvas = renderer.extract.canvas({
                target: backdrop.view,
                frame: new Rectangle(0, 0, width, height),
                resolution: density,
                clearColor: palette().void,
              }) as HTMLCanvasElement;
              canvas.style.width = `${width}px`;
              canvas.style.height = `${height}px`;
              backdrop.destroy();
              made.push({ key: `${system.region}:${label}`, title: system.region, detail: `${system.name} · ${label}`, canvas });
            }
          }
        }
        if (fx) {
          // Each recipe at a run of ages, left to right, on the void.
          const recipes: [string, number[], (effects: Effects) => void][] = [
            ['explosion, small hull', [30, 110, 240, 480, 900, 1700], (e) => e.explosion(0, 0, 0, 0, 0.6)],
            ['explosion, large hull', [30, 110, 240, 480, 900, 1700], (e) => e.explosion(0, 0, 0, 0, 2)],
            ['hull hit', [16, 60, 130, 260, 500], (e) => e.hullHit(0, 0, 0)],
            ['shield hit', [16, 60, 120, 200], (e) => e.shieldHit(0, 0, 0)],
            ['muzzle, gun', [10, 30, 60], (e) => e.muzzle(0, 0, 0, 0, 0, false, palette().amberBright)],
            ['muzzle, missile', [10, 60, 160, 400], (e) => e.muzzle(0, 0, 0, 0, 0, true, palette().danger)],
            ['point-defense intercept', [10, 40, 80], (e) => e.defenseIntercept(0, 0)],
            ['vent', [100, 400, 900], (e) => { for (let i = 0; i < 6; i++) e.vent(0, 0, 0, 0); }],
          ];
          const frame = 300;
          for (const [name, ages, play] of recipes) {
            const stage = new Container();
            for (const [index, age] of ages.entries()) {
              const effects = new Effects(`sheet:${name}`);
              play(effects);
              // Stepped as the game steps it, so drag and delays behave as they do there.
              for (let t = 0; t < age; t += 8) effects.update(Math.min(8, age - t));
              effects.view.position.set(frame * index + frame / 2, frame / 2);
              effects.view.scale.set(frame / (150 * PX_PER_UNIT));
              stage.addChild(effects.view);
            }
            const canvas = renderer.extract.canvas({
              target: stage,
              frame: new Rectangle(0, 0, frame * ages.length, frame),
              resolution: density,
              clearColor: palette().void,
            }) as HTMLCanvasElement;
            canvas.style.width = `${frame * ages.length}px`;
            canvas.style.height = `${frame}px`;
            stage.destroy({ children: true });
            made.push({ key: `fx:${name}`, title: name, detail: `at ${ages.join(', ')} ms · 150 units across`, canvas });
          }
        }
        for (const system of systems.values()) {
          if (skies || fx) break;
          if (only.length > 0 && !only.includes(system.id)) continue;
          for (const port of system.ports) {
            const look = worldLook(`${system.id}:${port.id}`, port.world, port.surfaceColour, port.accentColour);
            const baked = bakeWorld(
              renderer,
              look,
              // The star where it really is from this berth, as the flight view lights it.
              { angle: Math.atan2(-port.y, -port.x), lift: 0.5, colour: sceneLightOf(system).sun },
              radius * density,
            );
            const size = Math.ceil(radius * look.extent * 2);
            const sprite = new Sprite(baked.texture);
            sprite.anchor.set(0.5);
            sprite.scale.set(radius / baked.radiusPx);
            sprite.position.set(size / 2, size / 2);
            const stage = new Container();
            stage.addChild(sprite);
            const canvas = renderer.extract.canvas({
              target: stage,
              frame: new Rectangle(0, 0, size, size),
              resolution: density,
              clearColor: palette().void,
            }) as HTMLCanvasElement;
            canvas.style.width = `${size}px`;
            canvas.style.height = `${size}px`;
            stage.destroy({ children: true });
            baked.destroy();
            made.push({
              key: `${system.id}:${port.id}`,
              title: port.name,
              detail: `${system.name} · ${port.world.kind}${port.world.ring ? ' · ring' : ''} · lights ${port.world.lights}`,
              canvas,
            });
          }
        }
        if (made.length === 0) throw new Error(`no berth matched "${only.join(',')}"`);
        setCells(made);
      } catch (error) {
        setFailure(error instanceof Error ? error.message : String(error));
      } finally {
        renderer?.destroy();
      }
    })();
  }, [fx, only, radius, skies]);

  return (
    <div className="hull-sheet" data-ready={cells.length > 0 || failure !== undefined ? 'true' : 'false'}>
      <header className="hull-sheet__header">
        <h1>World sheet</h1>
        <p className="micro">
          Every berth&apos;s world at a disc radius of {radius}px · lit from where its star lies · baked by the
          code the flight view uses
        </p>
      </header>
      {failure !== undefined && <p className="hull-sheet__failure">{failure}</p>}
      <div className="world-sheet__grid">
        {cells.map((cell) => (
          <WorldCell key={cell.key} cell={cell} />
        ))}
      </div>
    </div>
  );
}

function WorldCell({ cell }: { cell: Cell }): React.JSX.Element {
  const holder = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (holder.current && cell.canvas.parentElement !== holder.current) {
      holder.current.replaceChildren(cell.canvas);
    }
  }, [cell]);
  return (
    <figure className="world-sheet__cell">
      <div className="hull-sheet__cell" ref={holder} />
      <figcaption className="hull-sheet__name">
        <span className="hull-sheet__title">{cell.title}</span>
        <span className="micro">{cell.detail}</span>
      </figcaption>
    </figure>
  );
}
