/** npm run dados: atualiza o índice, as invocações, os mais usados, os 5 Mains e os ninjas da sua coleção. */
import { downloadIndex, downloadNinja, downloadRanking, downloadSummons, downloadUsage, readCollection } from '../server/nexus.ts'

const index = await downloadIndex()
console.log(`Índice: ${index.length} personagens`)
console.log(`Invocações: ${(await downloadSummons()).length}`)
await downloadRanking()
const { owned } = await readCollection()
const slugs = [...index.filter(n => n.isMain).map(n => n.slug), ...Object.keys(owned)]
for (const [i, slug] of slugs.entries()) {
  try {
    await downloadNinja(slug, true)
    await downloadUsage(slug, true, true)
    console.log(`[${i + 1}/${slugs.length}] ${slug}`)
  } catch (err) {
    console.error(`[${i + 1}/${slugs.length}] ${slug}: ${(err as Error).message}`)
    process.exitCode = 1
  }
}
