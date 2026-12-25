// Only trusted dependencies are built here. Workspace TSX never enters the build.
import { build } from "esbuild"
await build({
  stdin: {
    contents: `
      const React = require('react')
      const { createRoot } = require('react-dom/client')
      const icons = require('lucide-react')
      const jsx = require('react/jsx-runtime')
      window.mountFolio = (entry, modules) => {
        const library = new Map([['react',React], ['react/jsx-runtime',jsx], ['lucide-react',icons]])
        function resolve(path) {
          if (library.has(path)) return library.get(path)
          const name = path.split('/').pop().replace(/\\.[jt]sx?$/, '')
          if (library.has(name)) return library.get(name)
          throw new Error('Unsupported import')
        }
        function load(name, factory) {
          const exports = {}
          factory(resolve, exports)
          const component = exports[name] || exports.default
          if (!component) throw new Error('Missing component export')
          return component
        }
        function change(map,key,delta) {
          const n=(map.get(key)||0)+delta
          if(n) map.set(key,n)
          else map.delete(key)
        }
        const counts = new Map()
        const defaults = new Map()
        for (const [alias, name, factory] of modules) {
          const Component = load(name, factory)
          function Linked(props) {
            const empty=!Object.keys(props).length
            React.useLayoutEffect(()=>{
              change(counts,alias,1)
              if(empty) change(defaults,alias,1)
              return ()=>{
                change(counts,alias,-1)
                if(empty) change(defaults,alias,-1)
              }
            },[empty])
            return React.createElement(Component, props)
          }
          library.set(alias, { __esModule:true, default:Linked, [alias]:Linked, [name]:Linked })
        }
        const Page = load(...entry)
        function Root() {
          React.useLayoutEffect(() => {
            const report = () => {
              const root = document.getElementById('root')
              const overflow = document.documentElement.scrollWidth > window.innerWidth + 1
              const empty = !root.innerText.trim() && !root.querySelector('img,svg,input,canvas,video')
              const unnamed = [...root.querySelectorAll('button,input:not([type=hidden]),select,textarea')].filter(el =>
                el.getClientRects().length && !(el.tagName==='BUTTON' && el.innerText?.trim()) && !el.labels?.length &&
                !el.getAttribute('aria-label') && !el.getAttribute('aria-labelledby') && !el.title &&
                !(el.type === 'submit' && el.value)).length
              parent.postMessage({type:'folio-rendered',overflow,empty,unnamed,instances:[...counts.values()].reduce((a,b)=>a+b,0),linked:counts.size,repeated:[...defaults.values()].some(n=>n>1)}, '*')
            }
            const observer = new ResizeObserver(report)
            const mutations = new MutationObserver(report)
            mutations.observe(document.getElementById('root'),{childList:true,subtree:true})
            observer.observe(document.getElementById('root'))
            window.addEventListener('resize',report)
            report()
            return () => {
              observer.disconnect()
              mutations.disconnect()
              window.removeEventListener('resize',report)
            }
          }, [])
          return React.createElement(Page)
        }
        createRoot(document.getElementById('root'), {onUncaughtError:window.previewFailed}).render(React.createElement(Root))
      }
    `,
    resolveDir:process.cwd(),
  },
  bundle:true, minify:true, platform:"browser", outfile:"public/folio-preview.js",
  define:{"process.env.NODE_ENV":'"production"'},
})
