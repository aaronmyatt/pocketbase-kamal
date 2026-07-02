// ─────────────────────────────────────────────────────────────────
//  pb_hooks/_lib/pipeline.js — Pipeline runner (Goja / CommonJS copy)
// ─────────────────────────────────────────────────────────────────
//
//  Mirror of pb_public/shared/pipeline.js, adapted for the PocketBase
//  JSVM (Goja) runtime. Two copies because Goja exposes modules via
//  CommonJS-style `require` while the browser file attaches to a
//  `pd` global. Keep them functionally identical.
//
//  Source: https://github.com/aaronmyatt/pdPipe/blob/main/pipeline.ts
//
//  WHY THIS FILE EXISTS
//  PocketBase auto-loads any `*.pb.js` file in pb_hooks/ at boot. Files
//  in `_lib/` (leading underscore + not `.pb.js`) are NOT auto-loaded —
//  they're only available via `require()`. That's why this file uses
//  the `_lib/` directory and the `.js` (not `.pb.js`) extension.
//  Ref: https://pocketbase.io/docs/js-overview/#modules
//
//  USAGE INSIDE A HOOK
//  ```js
//  const Pipeline = require(`${__hooks}/_lib/pipeline.js`)
//
//  onRecordAuthWithOTPRequest((e) => {
//    new Pipeline()
//      .pipe(logAuth)
//      .pipe(updateLastSeen)
//      .process({ user: e.record })
//      .catch((err) => console.log("[pipeline]", err.message))
//    e.next()
//  })
//  ```

function Pipeline(presetStages, defaultArgs) {
  // Defensive copy — callers must not be able to mutate the stage
  // list through their original array reference.
  this.stages = (presetStages || []).slice();
  this.defaultArgs = defaultArgs || {};
}

/**
 * Append a stage to the pipeline.
 *
 * Stages are plain functions: `(input) => input | Promise<input>`.
 *
 * @param  {Function} stage
 * @return {Pipeline} this — chainable
 */
Pipeline.prototype.pipe = function (stage) {
  this.stages.push(stage);
  return this;
};

/**
 * Execute the pipeline against `args`. Stages run in registration
 * order, each receiving the previous stage's output. Returns a
 * Promise resolving to the final accumulated input.
 *
 * @param  {object} args
 * @return {Promise<object>}
 */
Pipeline.prototype.process = function (args) {
  var initial = Object.assign({}, this.defaultArgs, args || {});

  if (this.stages.length === 0) return Promise.resolve(initial);

  return this.stages.reduce(function (chain, stage) {
    return chain.then(stage);
  }, Promise.resolve(initial));
};

// CommonJS export so hooks can `require()` it.
// Ref: https://pocketbase.io/docs/js-overview/#modules
module.exports = Pipeline;
