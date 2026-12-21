import { jsPDF } from "jspdf";
import { noInformation } from "./medical-summary";
import type { MedicalSummary } from "./medical-summary";

// Text-only PDF derived from the exact same structured summary as the preview.
// Standard font supports this English demo; move to embedded multilingual fonts before Urdu export.
export function makeSummaryPdf(summary:MedicalSummary,fictionalDemo=false){
  // The bundled standard font cannot accurately render Urdu or other complex scripts.
  // Fail explicitly rather than silently corrupting a patient name or medical fact.
  if(/[^\u0020-\u007e\u00a0-\u00ff\u2013\u2014\u2018-\u201d\u2022\u2026]/.test(JSON.stringify(summary)))
    throw Error("PDF font does not support some characters. Multilingual export is not available yet.");
  const doc=new jsPDF({unit:"mm",format:"a4"});
  const left=17,right=193,bottom=277,width=right-left;
  let y=20;
  const newPage=()=>{doc.addPage();y=20;};
  function line(text:string,size=10,bold=false,color:[number,number,number]=[42,62,77]){
    doc.setFont("helvetica",bold?"bold":"normal");doc.setFontSize(size);doc.setTextColor(...color);
    const lines:string[]=doc.splitTextToSize(text,width);
    for(const part of lines){if(y>bottom)newPage();doc.text(part,left,y);y+=size*0.43+1.5;}
  }
  line("CareLink | Medical summary",19,true,[15,39,68]);
  if(fictionalDemo)line("FICTIONAL REHEARSAL - NOT A CLINICAL DOCUMENT",10,true,[150,70,25]);
  line("Patient: "+summary.patientName,12,true);
  line("Masked reference: "+summary.maskedRef.replace(/•/g,"*"));
  line("Generated: "+summary.generatedAt);
  line("Shared and authorized records only. Original records unchanged.",9);
  y+=4;
  for(const section of summary.sections){
    if(y+16>bottom)newPage();
    line(section.title,12,true,[15,39,68]);
    if(!section.entries.length)line(noInformation);
    for(const entry of section.entries){
      line(entry.text);
      line("Source: "+entry.source+" | "+entry.recordTitle+" | "+entry.date,9,false,[82,102,121]);
      y+=2;
    }
    y+=3;
  }
  const total=doc.getNumberOfPages();
  for(let i=1;i<=total;i++){doc.setPage(i);doc.setFontSize(8);doc.setTextColor(82,102,121);doc.text("CareLink | Patient-specific summary",left,289);doc.text(i+" / "+total,right,289,{align:"right"});}
  doc.setProperties({title:"CareLink medical summary",subject:"Authorized patient medical summary"});
  return doc;
}
export function downloadSummaryPdf(summary:MedicalSummary,fictionalDemo=false){
  makeSummaryPdf(summary,fictionalDemo).save("CareLink-Medical-Summary-"+summary.generatedAt.slice(0,10)+".pdf");
}
