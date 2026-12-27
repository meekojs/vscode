import { defineEslint } from '@meekojs/eslint-plugin'

export default defineEslint(
	{
		ignores: ['**/artifacts/**', '**/.vscode-test/**'],
	},
	{
		name: 'meeko-vscode/defaults',
		rules: { 'no-control-regex': 'off' },
	},
	{
		name: 'meeko-vscode/source-imports',
		files: ['src/**/*.ts'],
		rules: {
			'no-restricted-imports': [
				'error',
				{
					patterns: [
						{
							group: ['./*.js', './**/*.js', '../*.js', '../**/*.js'],
							message: 'Use extensionless relative imports in TypeScript source; the build adds ESM extensions.',
						},
					],
				},
			],
		},
	},
)
