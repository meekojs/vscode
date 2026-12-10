import type { MeekoPrettierOptions } from '@meekojs/prettier-plugin'

import { type Config } from 'prettier'

const config: Config & MeekoPrettierOptions = {
	plugins: ['@meekojs/prettier-plugin', 'prettier-plugin-packagejson'],
	endOfLine: 'auto',
	overrides: [
		// The examples of the documentation are `html` fences in Meeko syntax: Prettier's HTML parser would change what they say.
		{
			files: '*.md',
			options: { embeddedLanguageFormatting: 'off' },
		},
	],
	printWidth: 800,
	semi: false,
	singleAttributePerLine: true,
	singleQuote: true,
	tabWidth: 2,
	useTabs: true,
}

export default config
