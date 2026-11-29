#!/usr/bin/env node
import { getWorkflowCwd, printBlock, readHookInput, resolveWorkflowStage, runLeeSpecKitJson } from './_lee_spec_kit_hook_utils.mjs';

// Equivalent CLI probe: npx lee-spec-kit workflow-audit --json
const inputResult = readHookInput();
if (!inputResult.ok) {
  printBlock('Codex stop hook input was malformed. Resolve the local hook setup before stopping.');
  process.exit(0);
}
const input = inputResult.value;
if (input?.stop_hook_active === true) {
  process.stdout.write(JSON.stringify({ continue: true }));
  process.exit(0);
}

const cwd = getWorkflowCwd(input);
const detectedResult = runLeeSpecKitJson(['detect', '--json'], cwd);
if (!detectedResult.ok) {
  printBlock('lee-spec-kit detection failed inside the stop hook. Resolve the local CLI or hook setup before stopping.');
  process.exit(0);
}
const detected = detectedResult.data;
if (!(detected?.status === 'ok' && detected?.isLeeSpecKitProject === true)) {
  process.stdout.write(JSON.stringify({ continue: true }));
  process.exit(0);
}

let auditCwd = cwd;
if (process.env.LEE_SPEC_KIT_SESSION_ID || process.env.CODEX_THREAD_ID) {
  const stageResult = resolveWorkflowStage(cwd);
  if (!stageResult.ok) {
    printBlock('The session Feature workspace could not be resolved before workflow audit. Resolve its workflow stage before stopping.');
    process.exit(0);
  }
  if (stageResult.data?.status === 'ok') auditCwd = stageResult.data.docsDir;
}
const auditResult = runLeeSpecKitJson(['workflow-audit', '--json'], auditCwd);
if (!auditResult.ok) {
  printBlock('lee-spec-kit workflow-audit failed inside the stop hook. Resolve the docs sync guardrail failure before stopping.');
  process.exit(0);
}
const audit = auditResult.data;
if (audit?.status === 'needs_sync') {
  if (audit.reasonCode === 'FEATURE_REFERENCE_IN_SHARED_DOC') {
    const locations = (audit.sharedDocViolations || []).map((item) => item.path + ':' + item.line).join(', ');
    printBlock('Remove concrete Feature/task references from shared project docs before stopping: ' + locations + '. Keep change tracking in the Feature docs.');
    process.exit(0);
  }
  if (audit.reasonCode === 'CODE_WITHOUT_DOCS_SYNC' && audit.activeFeatureDocPath && audit.changedCodePaths?.length === 0) {
    const maintenance = runLeeSpecKitJson(['workflow-audit', '--docs-maintenance', '--json'], cwd);
    if (
      maintenance.ok && maintenance.data?.docsDir === audit.docsDir &&
      maintenance.data?.completedMaintenanceFeaturePaths?.includes(audit.activeFeatureDocPath)
    ) {
      process.stdout.write(JSON.stringify({ continue: true }));
      process.exit(0);
    }
  }
  printBlock('Run one more pass and sync the active feature docs before stopping.');
  process.exit(0);
}
if (!(audit?.status === 'ok' || audit?.status === 'skipped')) {
  printBlock('lee-spec-kit workflow-audit returned a non-ok status inside the stop hook. Resolve the docs sync guardrail failure before stopping.');
  process.exit(0);
}

process.stdout.write(JSON.stringify({ continue: true }));
