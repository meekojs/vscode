import { defineEslint } from '@meekojs/eslint-plugin'
import globals from 'globals'

export default defineEslint(
	{
		unusedImports: true,
		rules: {
			// Only imports are kept in order: the rest of the Perfectionist preset is not enabled.
			'perfectionist/sort-imports': 'error',
			'perfectionist/sort-named-imports': 'error',
			'@typescript-eslint/consistent-type-imports': ['error', { prefer: 'type-imports', fixStyle: 'separate-type-imports' }],
		},
		ignores: ['**/artifacts/**', '**/.vscode-test/**', '**/.vsix-temp/**', '**/.code-cli/**'],
	},
	{
		// Stale eslint-disable comments fail, so every exception stays justified.
		name: 'meeko-vscode/defaults',
		linterOptions: { reportUnusedDisableDirectives: 'error' },
		rules: {
			// Unused bindings are errors, but a leading underscore marks a deliberately ignored one.
			'unused-imports/no-unused-vars': [
				'error',
				{
					argsIgnorePattern: '^_',
					varsIgnorePattern: '^_',
					caughtErrorsIgnorePattern: '^_',
					destructuredArrayIgnorePattern: '^_',
					ignoreRestSiblings: true,
				},
			],
			'prefer-const': ['error', { ignoreReadBeforeAssign: true }],
			'no-control-regex': 'off',
		},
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
	{
		// Runtime globals. Only JavaScript files need them: typescript-eslint turns `no-undef` off for TypeScript.
		name: 'meeko-vscode/node',
		files: ['**/*.{cjs,mjs}', 'scripts/**', 'tests/**'],
		languageOptions: { globals: { ...globals.node } },
	},
	{
		// CommonJS entry points (the VS Code test host) load their dependencies with require().
		name: 'meeko-vscode/commonjs',
		files: ['**/*.cjs'],
		languageOptions: { sourceType: 'commonjs' },
	},
)
