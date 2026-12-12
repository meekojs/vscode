import assert from 'node:assert/strict'
import { test } from 'node:test'

import { hostTarget } from '../../../scripts/lib/targets.ts'

test('chooses the host target from the platform and the architecture', () => {
	assert.equal(hostTarget('linux', 'x64'), 'linux-x64')
	assert.equal(hostTarget('darwin', 'arm64'), 'darwin-arm64')
	assert.equal(hostTarget('win32', 'x64'), 'win32-x64')
	assert.throws(() => hostTarget('freebsd', 'x64'), /Destino no admitido: freebsd-x64/)
	assert.throws(() => hostTarget('linux', 'ia32'), /Destino no admitido: linux-ia32/)
})
