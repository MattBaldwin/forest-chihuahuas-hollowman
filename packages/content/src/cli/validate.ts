/** `pnpm content:validate`: validate every definition and cross-reference; exit 1 on any problem. */
import { isIndexCurrent } from '../../scripts/content-index';
import { CONTENT_DEFS, CONTENT_TYPES } from '../generated/content-index';
import { validateGameContent } from '../game-content';
import { formatIssue } from '../registry';

let failed = false;
if (!isIndexCurrent()) {
  console.error('src/generated/content-index.ts is stale. Run `pnpm content:index`.');
  failed = true;
}
const issues = validateGameContent();
for (const issue of issues) console.error(formatIssue(issue));
if (issues.length) failed = true;

if (failed) {
  console.error(`Content validation failed with ${issues.length} issue(s).`);
  process.exit(1);
}
console.log(
  `Content OK: ${CONTENT_DEFS.length} definition(s) across ${CONTENT_TYPES.length} type(s).`,
);
