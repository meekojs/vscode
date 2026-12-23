import { join } from 'node:path'

import { writeFiles } from './files.ts'

const counter = `<script lang="ts">
import { signal } from "@meekojs/meeko";
const count=signal(0);
const bad: number = "invalid";
</script>
<template><button  class="counter" on:click="() => count.value++">{count.value}</button></template>
<style>.counter{color:red;}</style>
`
const semantic = `<script lang="ts">
const title = "Hola";
const enabled = true;
const items = [{ name: "Ada" }];
const handler = () => title;
const chosen = { name: "Ada" };
let mutable = 1;
</script>
<template>
  <button on:click="handler" if:condition="enabled" bind:title="title">{title} {chosen.name}</button>
  <ul><li each:of="items" each:as="item">{item.name}</li></ul>
  <component is="chosen"></component>
  <p>{chosen?.name} {mutable} {title}</p>
</template>
`
const dependentRoute = `import { definePage } from "@meekojs/meeko/framework";
import type { Data } from "../../contract-data.js";
export const route = definePage({ load: (): Data => null as unknown as Data });
`
const zones = `<script server lang="ts">
import { definePage } from "@meekojs/meeko/framework";
export const route = definePage({ load: () => ({ title: "Zones" }) });
</script>
<script lang="ts">
import { signal } from "@meekojs/meeko";
const props = defineProps<{ data: { title: string } }>();
const count = signal(0);
onMounted(() => {
  count.value = 1;
});
</script>
<template><p>{props.data.title} {count.value}</p></template>
`

/** Proyectos que abre la suite `language`. */
export interface HostProjects {
	/** Proyecto consumidor; aún sin Meeko instalado. */
	readonly consumer: string
	/** Segundo proyecto, sin Meeko: lo atiende el servidor incluido. */
	readonly secondary: string
	/** Archivo `.code-workspace` con los dos. */
	readonly workspace: string
}

/** Escribe en `root` los proyectos y el workspace de la suite `language`. */
export function writeProjects(root: string): HostProjects {
	const consumer = writeFiles(join(root, 'consumer'), {
		'package.json': '{"name":"meeko-consumer-test","private":true,"type":"module"}',
		'Counter.meeko': counter,
		'Semantic.meeko': semantic,
		'answer.ts': 'export const answer = "ok";',
		'Imported.meeko': '<script lang="ts">import { answer } from "./answer.js"; const text: string = answer;</script><template>{text}</template>',
		'app/styles/main.css': '.btn-primary { color: white; background: navy; }',
		'app/pages/index.meeko': '<script lang="ts"></script><template><p>Home</p></template>',
		// Un proyecto donde ya se ejecutó `meeko dev`: conserva la carpeta, sin descriptores.
		'existing/.meeko/dev/.keep': '',
		'contract-data.ts': 'export type Data = string;',
		'app/pages/dependent.meeko': '<script lang="ts">const props = defineProps<{ data: string }>();</script><template><p>{props.data}</p></template>',
		'app/pages/dependent.route.ts': dependentRoute,
		'app/pages/zones.meeko': zones,
		'app/layouts/default.meeko': '<script lang="ts">const props = defineProps<{ outlet: object; missing: string }>();</script><template><p>Layout</p></template>',
		'app/layouts/links.meeko': '<script lang="ts"></script><template><MeekoLink to="/" class="brand">Inicio</MeekoLink><MeekoOutlet /></template>',
	})
	const secondary = writeFiles(join(root, 'secondary'), {
		'Secondary.meeko': '<script lang="ts">const count = 1;</script><template><p>{count}</p></template>',
	})
	writeFiles(root, { 'meeko.code-workspace': '{"folders":[{"path":"consumer"},{"path":"secondary"}]}' })
	return { consumer, secondary, workspace: join(root, 'meeko.code-workspace') }
}
