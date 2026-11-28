#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export function readHookInput() {
  try {
    const raw = fs.readFileSync(0, 'utf8').trim();
    if (!raw) return { ok: true, value: {} };
    const value = JSON.parse(raw);
    if (typeof value?.session_id === 'string' && value.session_id.trim()) {
      process.env.LEE_SPEC_KIT_SESSION_ID = value.session_id.trim();
    }
    return {
      ok: true,
      value,
    };
  } catch (error) {
    const message =
      error instanceof Error ? error.message : 'Invalid Codex hook payload';
    return {
      ok: false,
      error: message,
    };
  }
}

const CLI_ENTRYPOINT = "/Volumes/sn850x/programming-2/lee-spec-kit/dist/index.js";
const HOOK_REPO_ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
  '..'
);
const WORKFLOW_ROOT_RELATIVE = "";

function docsRepositoryKey(docsDir) {
  if (typeof docsDir !== 'string' || !path.isAbsolute(docsDir)) return null;
  const result = spawnSync('git', ['rev-parse', '--git-common-dir', '--show-toplevel'], {
    cwd: docsDir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'],
  });
  const [common, gitRoot] = result.status === 0
    ? String(result.stdout || '').trim().split(/\r?\n/) : [];
  try {
    const canonicalDocsDir = fs.realpathSync.native(docsDir);
    return common && gitRoot
      ? JSON.stringify([
          fs.realpathSync.native(path.resolve(docsDir, common)),
          path.relative(fs.realpathSync.native(gitRoot), canonicalDocsDir),
        ])
      : canonicalDocsDir;
  } catch {
    return null;
  }
}

export function getWorkflowCwd(input = {}) {
  const fallback = path.resolve(HOOK_REPO_ROOT, WORKFLOW_ROOT_RELATIVE);
  const candidate = typeof input.cwd === 'string' && path.isAbsolute(input.cwd)
    ? path.resolve(input.cwd) : fallback;
  if (candidate === fallback) return fallback;
  const base = runLeeSpecKitJson(['detect', '--json'], fallback).data;
  const current = runLeeSpecKitJson(['detect', '--json'], candidate).data;
  const baseKey = docsRepositoryKey(base?.docsDir);
  return base?.isLeeSpecKitProject === true && current?.isLeeSpecKitProject === true &&
    baseKey && baseKey === docsRepositoryKey(current.docsDir)
    ? candidate : fallback;
}

export function runLeeSpecKit(args, cwd = process.cwd()) {
  return spawnSync(process.execPath, [CLI_ENTRYPOINT, ...args], {
    cwd,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}

export function runLeeSpecKitJson(args, cwd = process.cwd()) {
  const result = runLeeSpecKit(args, cwd);
  const stdout = String(result.stdout || '').trim();
  const stderr = String(result.stderr || '').trim();

  if (result.error) {
    return {
      ok: false,
      error: result.error.message || String(result.error),
      status: result.status ?? 1,
    };
  }

  if (result.status !== 0) {
    return {
      ok: false,
      error: stderr || stdout || `lee-spec-kit ${args.join(' ')} failed`,
      status: result.status ?? 1,
    };
  }

  if (!stdout) {
    return {
      ok: false,
      error: `lee-spec-kit ${args.join(' ')} returned empty JSON output`,
      status: result.status ?? 0,
    };
  }

  try {
    return {
      ok: true,
      data: JSON.parse(stdout),
      status: result.status ?? 0,
    };
  } catch (error) {
    const message =
      error instanceof Error ? error.message : 'Invalid JSON output from lee-spec-kit';
    return {
      ok: false,
      error: `${message}: ${stdout.slice(0, 200)}`,
      status: result.status ?? 0,
    };
  }
}

export function printAdditionalContext(hookEventName, additionalContext) {
  process.stdout.write(
    JSON.stringify({
      hookSpecificOutput: {
        hookEventName,
        additionalContext,
      },
    })
  );
}

export function printBlock(reason) {
  process.stdout.write(
    JSON.stringify({
      decision: 'block',
      reason,
    })
  );
}

export function resolveWorkflowStage(cwd, featureRef) {
  const initialArgs = featureRef
    ? ['workflow-stage', featureRef, '--json'] : ['workflow-stage', '--json'];
  let result = runLeeSpecKitJson(initialArgs, cwd);
  const fallback = getWorkflowCwd();
  if (!featureRef && process.env.LEE_SPEC_KIT_SESSION_ID && path.resolve(cwd) !== fallback &&
      result.ok && result.data?.reasonCode === 'FEATURE_SELECTION_REQUIRED') {
    result = runLeeSpecKitJson(['workflow-stage', '--json'], fallback);
  }
  const selectionSource = result.data?.selectionSource;
  const visited = new Set([path.resolve(cwd)]);
  while (result.ok && result.data?.status === 'ok' &&
      result.data.nextAction?.category === 'workspace_enter') {
    const stage = result.data;
    const directory = stage.nextAction.workingDirectory;
    if (typeof directory !== 'string' || !path.isAbsolute(directory) || visited.has(directory)) {
      return { ok: false, error: 'Feature workspace handoff could not be resolved.' };
    }
    visited.add(directory);
    const args = ['workflow-stage', stage.featureRef, '--json'];
    if (stage.component && stage.component !== 'single') args.push('--component', stage.component);
    const next = runLeeSpecKitJson(args, directory);
    const baseKey = docsRepositoryKey(stage.docsDir);
    if (!next.ok || next.data?.status !== 'ok' || next.data.featureRef !== stage.featureRef ||
        next.data.component !== stage.component ||
        !baseKey || docsRepositoryKey(next.data.docsDir) !== baseKey) {
      return { ok: false, error: 'Feature workspace handoff did not match the selected Feature.' };
    }
    next.data.selectionSource = selectionSource;
    result = next;
  }
  return result;
}

export function featureContextLines(stage) {
  return [
    `Selected Feature: ${stage.featureRef}`,
    `Feature selection source: ${stage.selectionSource || 'unknown'}`,
    `Feature docs directory: ${stage.docsDir}`,
    `Feature working directory: ${stage.nextAction?.workingDirectory || stage.workingDirectory || '(resolve workspace first)'}`,
    stage.stage === 'done'
      ? 'This Feature reached workflow done. New implementation work may start a new Feature; completed task history stays unchanged.'
      : 'Keep additional implementation and correction requests in this Feature as new tasks; synchronize its spec, plan, and decisions when scope changes, then recheck workflow-stage.',
    'Analysis and questions alone do not create tasks or Features. Create a separate Feature with --separate only for an explicit user request for new work or a split.',
  ];
}

export function unresolvedFeatureLines(stage) {
  const lines = [`Workflow stage is unresolved: ${stage.reasonCode}`];
  if (stage.reasonCode === 'NO_FEATURES') {
    lines.push('No Feature exists in this docs scope. Create the first Feature only when the user requested implementation.');
  } else {
    lines.push('Resolve the existing Feature by explicit ID. Selection failure never authorizes creating a new Feature.');
  }
  for (const feature of stage.featureCandidates || []) {
    lines.push(`Existing Feature: ${feature.featureRef} (component: ${feature.component})`);
  }
  return lines;
}
