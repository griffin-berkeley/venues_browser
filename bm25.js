// BM25 matching the course notebook (GScott-Rifer_BM25.ipynb) exactly, so the
// browser's search is the same system evaluated there:
//   tokenizer  [a-z0-9]+(?:'[a-z]+)? on lowercased text, no stopwords
//   idf(q)     = log(N / df_q)
//   term score = idf * tf*(k1+1) / (tf + k1*(1 - b + b*|D|/avgdl)),  k1=1.2, b=0.75
// A document is the configured fields concatenated (notebook: venue name + crawled text).
function tokenize(s){return String(s||"").toLowerCase().match(/[a-z0-9]+(?:'[a-z]+)?/g)||[];}
class BM25{
  constructor(docs, fields, {k1=1.2,b=0.75}={}){
    this.k1=k1;this.b=b;this.tf=[];this.len=[];this.df=new Map();
    docs.forEach(d=>{
      const text=fields.map(f=>Array.isArray(d[f])?d[f].join(" "):(d[f]??"")).join(" ");
      const tf=new Map(), toks=tokenize(text);
      for(const t of toks)tf.set(t,(tf.get(t)||0)+1);
      for(const t of tf.keys())this.df.set(t,(this.df.get(t)||0)+1);
      this.tf.push(tf);this.len.push(toks.length);
    });
    this.N=docs.length;this.avg=this.len.reduce((a,c)=>a+c,0)/Math.max(1,this.N);
  }
  search(q){
    const scores=new Map();
    for(const t of new Set(tokenize(q))){
      const df=this.df.get(t);if(!df)continue;
      const idf=Math.log(this.N/df);
      this.tf.forEach((tf,i)=>{const f=tf.get(t);if(!f)return;
        scores.set(i,(scores.get(i)||0)+idf*f*(this.k1+1)/(f+this.k1*(1-this.b+this.b*this.len[i]/this.avg)));});
    }
    for(const [i,s] of scores) if(s<=0) scores.delete(i); // notebook keeps only score > 0
    return scores;
  }
}
