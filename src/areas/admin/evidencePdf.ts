import { getDocument, GlobalWorkerOptions } from 'pdfjs-dist'
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'

GlobalWorkerOptions.workerSrc = workerUrl

// Paint pixels only. Never mount PDF links, forms, scripts or an embedded document.
export function renderPage(data: ArrayBuffer, number: number, canvas: HTMLCanvasElement) {
  const task = getDocument({data, maxImageSize: 16000000, useWasm:false, disableFontFace:true})
  const ready = task.promise.then(async doc => {
    const page = await doc.getPage(number)
    const {width,height} = page.getViewport({scale:1})
    const viewport = page.getViewport({scale:Math.min(2,1800/Math.max(width,height))})
    canvas.width = Math.ceil(viewport.width)
    canvas.height = Math.ceil(viewport.height)
    await page.render({canvas,viewport}).promise
    return doc.numPages
  })
  return {ready, dispose:()=>{void task.destroy()}}
}
