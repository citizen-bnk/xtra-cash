import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';

export async function collectionInvoice(loanId: string, amountCents: number, bankDetails: string | null) {
  const doc = await PDFDocument.create();
  const page = doc.addPage([595, 842]);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  page.drawRectangle({x:0,y:740,width:595,height:102,color:rgb(.19,.06,.27)});
  page.drawText('XTRA-CASH', {x:40,y:784,size:25,font:bold,color:rgb(1,.75,.2)});
  page.drawText('Loan payment request', {x:40,y:695,size:21,font:bold,color:rgb(.19,.06,.27)});
  const lines = [
    'Loan reference: '+loanId,
    'Overdue amount: ZAR '+(amountCents/100).toFixed(2),
    'Status: Payment due',
    'Open your loan in XTRA-CASH to review the current balance before paying.',
    ...(bankDetails ? ['Banking details for wallet funding:', ...bankDetails.split(/\r?\n/)] : ['Use the banking details shown in your XTRA-CASH wallet.']),
    'Use the unique reference shown in your wallet when funding it.',
    'Apply the available wallet funds to your loan after reconciliation.',
    'This request is not a payment receipt.',
  ];
  let y=655;
  for(const line of lines) {
    const clean=line.replace(/[^\x20-\x7e]/g,' ').slice(0,94);
    page.drawText(clean,{x:40,y,size:11,font,color:rgb(.19,.12,.24)});
    y-=25;
  }
  return Buffer.from(await doc.save()).toString('base64');
}
