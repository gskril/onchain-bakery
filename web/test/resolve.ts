import { registerHooks } from 'node:module'

// Resolve the imports that Next.js handles at build time, so that `node --test` can load the source directly
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('@/')) {
      const path = `../src/${specifier.slice(2)}.ts`
      return nextResolve(new URL(path, import.meta.url).href, context)
    }

    if (specifier === 'next/server') {
      return nextResolve('next/server.js', context)
    }

    return nextResolve(specifier, context)
  },
})
