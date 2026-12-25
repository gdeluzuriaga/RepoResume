import {resumeSections} from './core.mjs';
// A DOCX is a ZIP of XML parts. Store the small UTF-8 parts without compression.
function wordArchive(files){
  const content=[],directory=[],encoder=new TextEncoder();
  let offset=0,directorySize=0;
  for(const [path,xml] of Object.entries(files)){
    const name=encoder.encode(path),data=encoder.encode(xml);
    let crc=-1;
    for(const byte of data){
      crc^=byte;
      for(let i=0;i<8;i++)crc=(crc>>>1)^((crc&1)?0xedb88320:0);
    }
    const header=new DataView(new ArrayBuffer(30));
    header.setUint32(0,0x04034b50,true);
    header.setUint16(4,20,true);header.setUint16(12,33,true);
    header.setUint32(14,~crc,true);
    header.setUint32(18,data.length,true);header.setUint32(22,data.length,true);
    header.setUint16(26,name.length,true);
    const entry=new DataView(new ArrayBuffer(46));
    entry.setUint32(0,0x02014b50,true);entry.setUint16(4,20,true);
    new Uint8Array(entry.buffer,6,26).set(new Uint8Array(header.buffer,4));
    entry.setUint32(42,offset,true);
    content.push(header,name,data);directory.push(entry,name);
    offset+=30+name.length+data.length;directorySize+=46+name.length;
  }
  const end=new DataView(new ArrayBuffer(22));
  end.setUint32(0,0x06054b50,true);
  end.setUint16(8,directory.length/2,true);end.setUint16(10,directory.length/2,true);
  end.setUint32(12,directorySize,true);end.setUint32(16,offset,true);
  return new Blob([...content,...directory,end],{type:'application/vnd.openxmlformats-officedocument.wordprocessingml.document'});
}
const xmlText=value=>value.toWellFormed().replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]/g,'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
export function wordResume(model,template){
  const compact=template==='compact',modern=template==='modern';
  const accent=modern?'174F80':compact?'30343B':'275441';
  const body=[],p=model.person;
  function line(text,kind='body',page=false){
    if(!text)return;
    const heading=kind==='heading',name=kind==='name',bullet=kind==='bullet';
    const size=name?(compact?38:48):heading?20:compact?20:22;
    const color=heading||kind==='role'?accent:kind==='sample'?'874000':'192624';
    const font=name&&!modern&&!compact?'Georgia':'Arial';
    const space=compact?50:90;
    let props=heading||name||kind==='project'?'<w:keepNext/>':'';
    if(page)props+='<w:pageBreakBefore/>';
    if(heading&&!compact)props+='<w:pBdr><w:bottom w:val="single" w:sz="6" w:space="3" w:color="'+accent+'"/></w:pBdr>';
    props+='<w:spacing w:before="'+(heading?space*2:0)+'" w:after="'+(heading?space+60:space)+'"/>';
    if(bullet)props+='<w:ind w:left="300" w:hanging="300"/>';
    if(modern&&['name','role','contact'].includes(kind))props+='<w:jc w:val="center"/>';
    const bold=['heading','role','project','sample'].includes(kind)||(name&&(modern||compact));
    const runs=xmlText(text).split(/\r?\n/).map(t=>'<w:t xml:space="preserve">'+t+'</w:t>').join('<w:br/>');
    body.push('<w:p><w:pPr>'+props+'</w:pPr><w:r><w:rPr><w:rFonts w:ascii="'+font+'" w:hAnsi="'+font+'"/>'+(bold?'<w:b/>':'')+'<w:color w:val="'+color+'"/><w:sz w:val="'+size+'"/></w:rPr>'+runs+'</w:r></w:p>');
  }
  if(model.sample)line('FICTIONAL SAMPLE — NOT FOR SUBMISSION','sample');
  line(p.name||'Your name','name');line(p.role||'Target role','role');line(p.contact,'contact');
  for(const section of resumeSections(model)){
    line(section.heading.toUpperCase(),'heading',section.page);
    if(section.groups){
      for(const group of section.groups){
        line(group.project,'project');
        for(const claim of group.claims)line('•  '+claim.text,'bullet');
      }
    }else line(section.content);
  }
  const margin=compact?750:1080;
  return wordArchive({
    '[Content_Types].xml':'<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>',
    '_rels/.rels':'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>',
    'word/document.xml':'<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>'+body.join('')+'<w:sectPr><w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="'+margin+'" w:bottom="'+margin+'" w:left="'+margin+'" w:right="'+margin+'" w:header="360" w:footer="360" w:gutter="0"/></w:sectPr></w:body></w:document>'
  });
}
