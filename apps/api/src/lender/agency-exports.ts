import { BadRequestException } from '@nestjs/common';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';

export async function validateContractText(values: string[]) {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  try {
    for (const value of values) for (const line of value.split('\n')) {
      if (/[\u0000-\u001f\u007f]/u.test(line)) throw new Error();
      font.encodeText(line);
    }
  } catch {
    throw new BadRequestException('The agreement contains characters this PDF renderer cannot preserve. Replace unsupported formatting or ask compliance for an accessible signing format.');
  }
}

type Brand = { name:string; logo?:Buffer };
type SignedImage = { label:string; png:Buffer; initials?:string|null };
export async function makeAgencyPdf(lines: string[], brand?:Brand, signatures:SignedImage[] = []) {
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  let page = pdf.addPage([595.28,841.89]);
  const logo = brand?.logo ? await pdf.embedPng(brand.logo) : undefined;
  const header = (p:typeof page) => {
    if (logo) { const scale=Math.min(120/logo.width,32/logo.height); p.drawImage(logo,{x:49,y:800,width:logo.width*scale,height:logo.height*scale}); }
    else if (brand) p.drawText(brand.name,{font,size:10,x:49,y:812});
  };
  header(page);
  let y=789;
  const draw = (line: string, size: number) => {
    if (y < 55) { page = pdf.addPage([595.28,841.89]); header(page); y=789; }
    if (line) page.drawText(line,{font,size,x:49,y,color:rgb(.105,.15,.29)});
    y-=size+5;
  };
  lines.forEach((value,index)=>{
    const size = index===0 ? 13 : 10;
    let line='';
    for (const ch of value) {
      if (font.widthOfTextAtSize(line+ch,size)>490) {
        const boundary = line.lastIndexOf(' ');
        if (boundary > 0) { draw(line.slice(0,boundary),size);line=line.slice(boundary+1); }
        else { draw(line,size);line=''; }
      }
      line+=ch;
    }
    draw(line,size);
  });
  if (signatures.length) {
    const signedPage=pdf.addPage([595.28,841.89]); header(signedPage);
    signedPage.drawText('Recorded electronic signatures',{font,size:14,x:49,y:770});
    for (const [index,signature] of signatures.entries()) {
      const y=715-index*160, image=await pdf.embedPng(signature.png);
      signedPage.drawText(signature.label.slice(0,75),{font,size:10,x:49,y});
      if(signature.initials) signedPage.drawText('Electronic initials: '+signature.initials,{font,size:10,x:49,y:y-15});
      const scale=Math.min(220/image.width,85/image.height);
      signedPage.drawImage(image,{x:49,y:y-100,width:image.width*scale,height:image.height*scale});
    }
  }
  return pdf.save();
}

const xml = (text:string) => text.replace(/[&<>"']/g,c=>({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;' })[c]!);
const crc32 = (bytes:Buffer) => {
  let crc=0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let j=0;j<8;j++) crc=(crc>>>1)^((crc&1)?0xedb88320:0);
  }
  return (crc^0xffffffff)>>>0;
};

// Small uncompressed OOXML package using only fixed, internal part names.
function zip(entries: Record<string,string|Buffer>) {
  const local:Buffer[]=[], central:Buffer[]=[];
  let offset=0;
  for (const [file,markup] of Object.entries(entries)) {
    const name=Buffer.from(file), data=typeof markup === 'string' ? Buffer.from(markup) : markup, crc=crc32(data);
    const l=Buffer.alloc(30), c=Buffer.alloc(46);
    l.writeUInt32LE(0x04034b50);l.writeUInt16LE(20,4);l.writeUInt16LE(0x21,12);
    l.writeUInt32LE(crc,14);l.writeUInt32LE(data.length,18);l.writeUInt32LE(data.length,22);l.writeUInt16LE(name.length,26);
    c.writeUInt32LE(0x02014b50);c.writeUInt16LE(20,4);c.writeUInt16LE(20,6);c.writeUInt16LE(0x21,14);
    c.writeUInt32LE(crc,16);c.writeUInt32LE(data.length,20);c.writeUInt32LE(data.length,24);c.writeUInt16LE(name.length,28);c.writeUInt32LE(offset,42);
    local.push(l,name,data);central.push(c,name);offset+=l.length+name.length+data.length;
  }
  const end=Buffer.alloc(22), size=central.reduce((n,part)=>n+part.length,0), count=Object.keys(entries).length;
  end.writeUInt32LE(0x06054b50);end.writeUInt16LE(count,8);end.writeUInt16LE(count,10);end.writeUInt32LE(size,12);end.writeUInt32LE(offset,16);
  return Buffer.concat([...local,...central,end]);
}

export function makeAgencyDocx(lines:string[], brand?:Brand, signatures:SignedImage[] = []) {
  const width=brand?.logo?.readUInt32BE(16) || 120, height=brand?.logo?.readUInt32BE(20) || 32;
  const scale=Math.min(120/width,32/height);
  const cx=Math.round(width*scale*9525), cy=Math.round(height*scale*9525);
  const headerParts:Record<string,string|Buffer> = brand ? {
    'word/_rels/document.xml.rels':'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rIdHeader" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/header" Target="header1.xml"/></Relationships>',
    'word/header1.xml':'<w:hdr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><w:p><w:r>'+
      (brand.logo ? `<w:drawing><wp:inline xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"><wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="1" name="Lender logo"/><a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="0" name="Lender logo"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="rIdImage"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing>` : '<w:t>'+xml(brand.name)+'</w:t>')+'</w:r></w:p></w:hdr>',
    ...(brand.logo ? {'word/media/lender.png':brand.logo,
      'word/_rels/header1.xml.rels':'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rIdImage" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/lender.png"/></Relationships>'} : {}),
  } : {};
  const signatureParts:Record<string,string|Buffer> = {};
  const signatureParagraphs=signatures.map((signature,index)=>{
    const width=signature.png.readUInt32BE(16), height=signature.png.readUInt32BE(20);
    const scale=Math.min(220/width,85/height), cx=Math.round(width*scale*9525), cy=Math.round(height*scale*9525);
    signatureParts['word/media/signature'+index+'.png']=signature.png;
    return '<w:p><w:r><w:t>'+xml(signature.label)+'</w:t></w:r></w:p>'+
      `<w:p><w:r><w:drawing><wp:inline xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"><wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="${index+2}" name="Recorded signature"/><a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="${index+2}" name="Recorded signature"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="rIdSignature${index}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>`;
  }).join('');
  if(signatures.length) signatureParts['word/_rels/document.xml.rels']='<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'+
    (brand?'<Relationship Id="rIdHeader" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/header" Target="header1.xml"/>':'')+
    signatures.map((_,index)=>`<Relationship Id="rIdSignature${index}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/signature${index}.png"/>`).join('')+'</Relationships>';
  return zip({
    ...headerParts, ...signatureParts,
    '[Content_Types].xml':'<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>' + (brand ? '<Override PartName="/word/header1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.header+xml"/><Default Extension="png" ContentType="image/png"/>' : '') + (signatures.length && !brand ? '<Default Extension="png" ContentType="image/png"/>' : '') + '</Types>',
    '_rels/.rels':'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>',
    'word/document.xml':'<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><w:body>'+
      lines.map((line,i)=>'<w:p><w:r>'+(i===0?'<w:rPr><w:b/><w:sz w:val="30"/></w:rPr>':'')+'<w:t xml:space="preserve">'+xml(line)+'</w:t></w:r></w:p>').join('')+signatureParagraphs+(brand ? '<w:sectPr><w:headerReference w:type="default" r:id="rIdHeader"/></w:sectPr>' : '')+'</w:body></w:document>',
  });
}
