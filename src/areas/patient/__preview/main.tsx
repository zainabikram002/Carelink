import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '../../../base.css'
import { PatientLabPreview } from './PreviewApp'

const root = document.getElementById('root')
if (!root) throw new Error('Module B preview root is missing.')

createRoot(root).render(<StrictMode><PatientLabPreview /></StrictMode>)
