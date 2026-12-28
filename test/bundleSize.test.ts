// @vitest-environment node
import { gzipSync } from 'node:zlib';
import { build } from 'esbuild';
import { describe, expect, it } from 'vitest';

/**
 * The gzipped size of the library's own code, every component with its shape, view, styles, controller and functions.
 * First measured when `treeDiagram` and its `layoutTree` joined it (stateui-hard-ip.md, Size); raised to 235,300 bytes
 * when `richText` with its block model and Markdown computes joined it, to 250,454 when `richTextField` did, whose
 * editing model, view and undo history add about 13 KB (stateui-text-editor.md, T2), and to 263,957 when the editor's paste,
 * link panel, tables and mentions (T3, T4), the table's pinned and resizable columns and `actionBar` (stateui-component-gaps.md, C1) did,
 * and to 280,681 when the conversation molecules (C2), the three chart types, `meter` and `sparkline` (C3) did, and to 305,532 when the date and time views (C4), the smaller controls (C5) and the media components (C6: the
 * `qrCode` encoder, `lightbox`, `mediaPlayer` and `fileField`'s crop step) did, and to 323,941 when the editor's comments (T6) and
 * images (T7) did, and to 342,419 at statenet-seed.md's stage 3: `appFrame` adds about 2.65 KB, and most of the growth
 * since 323,941 is the 3D play and edit code (`shared/play`, `shared/model`, `scene3d/repeat`) in the eager bundle,
 * proposed to move behind the `scene3d` lazy load (since moved to `@punyts/stateui-game`, which the gate counts), and to 363,431 when the layout sheet gained `shrink`, `basis`, `minWidth`,
 * `maxWidth`, `justify` and `overflow` (copied into each of the six layout components) and nine components the label
 * truncation rules (component-behaviour-vocabulary.md), and to 385,483 when stateui-2d gained connectors, their routing,
 * arrangement and snapping (stateui-2d-connectors.md), which the drawing's renderers run, and to 404,829 when the
 * document components (documents.md) did, with `@punyts/stateui-folio`, the export to WordprocessingML they write, and to 426,428 when `sheet` (spreadsheets.md) did,
 * with its formulas, formats and the grid it draws, and to 453,173 when it gained workbooks of sheets in tabs, the text, trap,
 * math and time functions and conditional formats (spreadsheets.md), and to 476,528 with the theme presentation
 * (theme-presentation.md): the controllers that read chosen values, and the field sheet each field copies gaining the
 * required mark, error style and help tip, and to 504,098 with the second and third tiers of component looks
 * (component-looks.md): their CSS in forty components and the chart's and sparkline's curves and markers. Component functions add to this
 * bundle, so it has a gate like stateui-3d's chunk: the test fails when it is more than 5% above the measure. A component
 * that needs more raises the measure in the same commit, with the reason. The 2D and game libraries the controllers import
 * (`@punyts/stateui-2d`, `@punyts/stateui-game`, `@punyts/stateui-folio`) are counted with it; the other punyts libraries are left out
 */
const MEASURED_GZIP_BYTES = 504_098;
/** The punyts libraries left out of the measure: all but the 2D and game code, which moved out of this package */
const EXTERNAL = ['core', 'expression', 'state', 'state-sync', 'stateui', 'stateui-app', 'stateui-3d'].flatMap((name) => [`@punyts/${name}`, `@punyts/${name}/*`]);
const GZIP_LIMIT = Math.floor(MEASURED_GZIP_BYTES * 1.05);

describe('the components bundle', () => {
    it('should stay under its gzip gate', async () => {
        // Arrange: the built `register` entry, minified, with the punyts libraries it builds on left out but the 2D and game code
        const result = await build({ entryPoints: ['dist/register.js'], bundle: true, minify: true, format: 'esm', write: false, external: EXTERNAL, logLevel: 'silent' });

        // Act
        const gzipped = gzipSync(result.outputFiles[0]!.contents, { level: 9 }).length;

        // Assert
        expect(gzipped, `the components bundle is ${gzipped} bytes gzipped, the gate is ${GZIP_LIMIT}`).toBeLessThanOrEqual(GZIP_LIMIT);
    }, 60_000);
});
