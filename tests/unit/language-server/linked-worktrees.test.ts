import assert from 'node:assert/strict'
import { rmSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'

import { LinkedWorktrees } from '../../../src/language-server/linked-worktrees'
import { writeFiles } from '../../host/files'
import { temporaryFolder } from '../../support/temporary'

/** A repository with a linked worktree, a submodule and a nested clone inside. */
function repository(context: Parameters<typeof temporaryFolder>[0]): string {
	return writeFiles(join(temporaryFolder(context), 'web'), {
		'.claude/worktrees/task/.git': 'gitdir: /work/web/.git/worktrees/task\n',
		'.claude/worktrees/task/app/page.meeko': '',
		'.git/HEAD': 'ref: refs/heads/main\n',
		'app/page.meeko': '',
		'clone/.git/HEAD': 'ref: refs/heads/main\n',
		'module/.git': 'gitdir: ../.git/modules/module\n',
	})
}

test('only the changes of a linked worktree inside the folder are ignored', (context) => {
	const web = repository(context)
	const worktrees = new LinkedWorktrees()
	const cases: readonly [string, boolean][] = [
		['.claude/worktrees/task/app/page.meeko', true],
		['.claude/worktrees/task/package.json', true],
		['.claude/worktrees/notes.ts', false],
		['app/page.meeko', false],
		['clone/index.ts', false],
		['module/index.ts', false],
	]
	for (const [path, ignored] of cases) assert.equal(worktrees.ignores(web, join(web, path)), ignored, path)
})

test('a workspace folder that is itself a worktree gets its changes', (context) => {
	const task = join(repository(context), '.claude/worktrees/task')
	assert.equal(new LinkedWorktrees().ignores(task, join(task, 'app/page.meeko')), false)
})

test('a worktree with an opened document gets its changes from then on', (context) => {
	const web = repository(context)
	const page = join(web, '.claude/worktrees/task/app/page.meeko')
	const worktrees = new LinkedWorktrees()
	worktrees.opened(page)
	assert.equal(worktrees.ignores(web, page), false)
})

test('the changes of a deleted worktree stay ignored', (context) => {
	const web = repository(context)
	const task = join(web, '.claude/worktrees/task')
	const worktrees = new LinkedWorktrees()
	worktrees.ignores(web, join(task, 'package.json'))
	rmSync(task, { recursive: true })
	assert.equal(worktrees.ignores(web, join(task, 'app/page.meeko')), true)
})
