import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { parse } from 'yaml';

const root = new URL('../../../', import.meta.url);
const read = (path: string) => readFileSync(new URL(path, root), 'utf8');

test('every skill has valid YAML frontmatter with its directory name and a non-empty description', () => {
  const skills = readdirSync(new URL('integrations/skills/', root)).sort();
  assert.ok(skills.includes('flow'));
  assert.ok(skills.includes('epic'));
  for (const skill of skills) {
    const match = /^---\n([\s\S]*?)\n---\n/.exec(read(`integrations/skills/${skill}/SKILL.md`));
    assert(match?.[1], `${skill}: missing frontmatter`);
    let fields: { name?: unknown; description?: unknown } | null;
    try {
      fields = parse(match[1]);
    } catch (error) {
      assert.fail(`${skill}: ${error}`);
    }
    assert.equal(fields?.name, skill);
    assert.ok(typeof fields?.description === 'string' && fields.description.trim(), `${skill}: invalid description`);
  }
});
