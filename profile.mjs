// Read only the main Word document. Never load links, macros or embedded objects.
export async function profileText(file){
  const limit=2*1024*1024;
  if(!file.size||file.size>limit)throw Error();
  if(/\.(txt|md)$/i.test(file.name))return file.text();
  if(!/\.docx$/i.test(file.name))throw Error();
  const bytes=new Uint8Array(await file.arrayBuffer()),view=new DataView(bytes.buffer);
  const short=i=>view.getUint16(i,true),long=i=>view.getUint32(i,true);
  const decode=data=>new TextDecoder('utf-8',{fatal:true}).decode(data);
  let end=bytes.length-22;
  while(end>=0&&end>=bytes.length-65557&&long(end)!==0x06054b50)end--;
  if(end<0||long(end)!==0x06054b50||short(end+10)>1024)throw Error();
  let pos=long(end+16);
  for(let n=0;n<short(end+10);n++){
    if(long(pos)!==0x02014b50)throw Error();
    const size=short(pos+28),name=decode(bytes.subarray(pos+46,pos+46+size));
    if(name==='word/document.xml'){
      const method=short(pos+10),offset=long(pos+42),expected=long(pos+24);
      if(short(pos+8)&1||![0,8].includes(method)||expected>limit||long(offset)!==0x04034b50)throw Error();
      const start=offset+30+short(offset+26)+short(offset+28);
      const payload=bytes.subarray(start,start+long(pos+20));
      let stream=new Blob([payload]).stream();
      if(method===8)stream=stream.pipeThrough(new DecompressionStream('deflate-raw'));
      const result=new Uint8Array(expected);
      let length=0;
      for await(const chunk of stream){result.set(chunk,length);length+=chunk.length;}
      if(length!==expected)throw Error();
      const xml=decode(result);
      if(/<!DOCTYPE|<!ENTITY/i.test(xml))throw Error();
      const doc=new DOMParser().parseFromString(xml,'application/xml');
      if(doc.querySelector('parsererror'))throw Error();
      const ns='http://schemas.openxmlformats.org/wordprocessingml/2006/main';
      for(const tag of ['ins','del','moveFrom','moveTo','vanish','webHidden','altChunk']){
        if(doc.getElementsByTagNameNS(ns,tag).length)throw Error();
      }
      const lines=[];
      for(const paragraph of doc.getElementsByTagNameNS(ns,'p')){
        let line='';
        for(const el of paragraph.getElementsByTagNameNS(ns,'*')){
          if(el.localName==='t')line+=el.textContent;
          if(el.localName==='tab')line+='   ';
          if(el.localName==='br')line+='\n';
        }
        if(line.trim())lines.push(line.trim());
      }
      return lines.join('\n');
    }
    pos+=46+size+short(pos+30)+short(pos+32);
  }
  throw Error();
}
