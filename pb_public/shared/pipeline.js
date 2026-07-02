// ─────────────────────────────────────────────────────────────────
//  shared/pipeline.js — vendored sequential async pipeline runner
// ─────────────────────────────────────────────────────────────────
//
//  Adapted (one-to-one, TypeScript stripped) from:
//    https://github.com/aaronmyatt/pdPipe/blob/main/pipeline.ts
//
//  A Pipeline is a list of `stage(input) -> input | Promise<input>`
//  functions threaded together by promise resolution. Each stage
//  receives the accumulated input object, may mutate or replace
//  fields, and returns it (sync or async). The shape stays uniform
//  end-to-end, so adding / re-ordering / removing stages is a one-
//  line edit.
//
//  This is the **preferred extension medium** for non-trivial flows
//  in this template — see pb_public/shared/pipelines.js for reusable
//  pipelines and components/Home.js for usage in actions.
//
//  Mirror copy for the PocketBase JSVM (hooks / migrations) lives at:
//    pb_hooks/_lib/pipeline.js
//  Two copies because the two runtimes (browser globals vs Goja
//  CommonJS) want different export styles. Keep them in sync.
//
//  REPL examples (paste into devtools):
//
//    const greet = new $$.Pipeline()
//      .pipe((x) => ({ ...x, greeting: `Hello, ${x.name}!` }))
//      .pipe(async (x) => { await new Promise(r => setTimeout(r,100));
//                           return { ...x, slow: true }; });
//
//    await greet.process({ name: "world" });
//      → { name: "world", greeting: "Hello, world!", slow: true }

// defaultArgs: every call to .process() starts with these values
// merged in as defaults — call-time args take precedence. Useful
// for setting config, environment flags, or shared context without
// passing them through every stage manually.

// Ref: Object.assign in the process() method below
// const withDefaults = new $$.Pipeline([
//   (x) => ({ ...x, upper: x.name.toUpperCase() }),
//   async (x) => { await new Promise(r => setTimeout(r,10));
//                 return { ...x, len: x.name.length }; }
// ], { scope: "repl", timestamp: Date.now() });

// await withDefaults.process({ name: "alice" });
// → { name: "alice", upper: "ALICE", len: 5, scope: "repl", timestamp: ... }

(function () {
  // ── Pipeline class ──
  //
  // @param {Array<Function>} [presetStages] - initial list of stages
  // @param {object}          [defaultArgs]  - merged into each `process` input
  function Pipeline(presetStages, defaultArgs) {
    // Defensive copy so callers can't mutate our stage list through
    // the array reference they passed in.
    this.stages = (presetStages || []).slice();
    this.defaultArgs = defaultArgs || {};
  }

  /**
   * Append a stage to the pipeline.
   *
   * Stages are plain functions: `(input) => input | Promise<input>`.
   * The return value (or its resolution) is passed to the next stage.
   *
   * @param  {Function} stage
   * @return {Pipeline} this — for chaining: `.pipe(a).pipe(b).pipe(c)`
   */
  Pipeline.prototype.pipe = function (stage) {
    this.stages.push(stage);
    return this;
  };

  /**
   * Execute the pipeline against `args`. Stages run in registration
   * order, each receiving the previous stage's output.
   *
   * @param  {object} args - initial input object
   * @return {Promise<object>} final output after the last stage
   */
  Pipeline.prototype.process = function (args) {
    // Shallow-merge defaults underneath the call-time input so callers
    // can override per-call. Object.assign — not spread — so we stay
    // compatible with ES2015 targets if you ever transpile.
    // Ref: https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Object/assign
    var initial = Object.assign({}, this.defaultArgs, args || {});

    if (this.stages.length === 0) return Promise.resolve(initial);

    // Reduce stages into a single promise chain:
    //   stage1(initial).then(stage2).then(stage3) ...
    // Ref: https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Array/reduce
    return this.stages.reduce(function (chain, stage) {
      return chain.then(stage);
    }, Promise.resolve(initial));
  };

  // Expose on the shared `$$` namespace alongside theme / hashRouter / pb.
  globalThis.$$ = globalThis.$$ || {};
  globalThis.$$.Pipeline = Pipeline;
})();
