'use strict';
/* 縦書きビューアー試作: 青空文庫txt / zip 対応
   本文表示はこのまま Android WebView に載せる想定。 */

function escapeHtml(s) {
  return s.replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[c]));
}

/* 青空文庫のルビ記法をトークン化する。
   ｜漢字《かんじ》 と 漢字《かんじ》 の両方に対応。 */
function tokenize(s) {
  const tokens = [];
  const pushText = (t) => { if (t) tokens.push({ t: 'text', s: t }); };
  let i = 0;
  while (i < s.length) {
    if (s[i] === '｜') {
      const open = s.indexOf('《', i);
      const close = open >= 0 ? s.indexOf('》', open) : -1;
      if (open > i && close > open) {
        tokens.push({ t: 'ruby', base: s.slice(i + 1, open), rt: s.slice(open + 1, close) });
        i = close + 1;
        continue;
      }
      pushText('｜'); i += 1; continue;
    }
    if (s[i] === '《') {
      const close = s.indexOf('》', i);
      const last = tokens[tokens.length - 1];
      if (close > i && last && last.t === 'text') {
        const m = last.s.match(/[一-鿿々ヶヵ]+$/);
        if (m) {
          last.s = last.s.slice(0, last.s.length - m[0].length);
          if (!last.s) tokens.pop();
          tokens.push({ t: 'ruby', base: m[0], rt: s.slice(i + 1, close) });
          i = close + 1;
          continue;
        }
      }
      pushText('《'); i += 1; continue;
    }
    let j = i;
    while (j < s.length && s[j] !== '｜' && s[j] !== '《') j += 1;
    pushText(s.slice(i, j));
    i = j;
  }
  return tokens;
}

function tokenLen(tok) {
  return Array.from(tok.t === 'ruby' ? tok.base : tok.s).length;
}
function tokensLen(tokens) {
  return tokens.reduce((a, t) => a + tokenLen(t), 0);
}
function tokensToHtml(tokens) {
  return tokens.map((tok) => {
    if (tok.t === 'ruby') {
      return '<ruby>' + escapeHtml(tok.base) + '<rt>' + escapeHtml(tok.rt) + '</rt></ruby>';
    }
    if (tok.t === 'link') {
      return '<a href="' + escapeHtml(tok.href) + '" target="_blank" rel="noopener">'
        + escapeHtml(tok.s) + '</a>';
    }
    return escapeHtml(tok.s);
  }).join('');
}
function tokensPlain(tokens) {
  return tokens.map((tok) => (tok.t === 'ruby' ? tok.base : tok.s)).join('');
}

/* 青空文庫形式のtxtを、題名・著者・本文ブロックに分ける。 */
function parseAozora(rawText, fileName) {
  const text = rawText.replace(/\r\n?/g, '\n').replace(/^﻿/, '');
  let lines = text.split('\n');
  let title = '';
  let author = '';

  // ヘッダ（題名・著者・記号説明）を切り離す
  const sepIdx = [];
  for (let i = 0; i < Math.min(lines.length, 80); i += 1) {
    if (/^-{10,}$/.test(lines[i].trim())) sepIdx.push(i);
  }
  if (sepIdx.length >= 2) {
    const head = lines.slice(0, sepIdx[0]).map((l) => l.trim()).filter(Boolean);
    if (head[0]) title = head[0];
    if (head[1]) author = head[1];
    lines = lines.slice(sepIdx[1] + 1);
  } else if (sepIdx.length === 1) {
    const head = lines.slice(0, sepIdx[0]).map((l) => l.trim()).filter(Boolean);
    if (head[0]) title = head[0];
    if (head[1]) author = head[1];
    lines = lines.slice(sepIdx[0] + 1);
  }

  // 底本以降のフッタを切り離す
  const footIdx = lines.findIndex((l) => /^底本[：:]/.test(l.trim()));
  if (footIdx >= 0) lines = lines.slice(0, footIdx);

  if (!title) title = (fileName || '無題').replace(/\.(txt|text|zip)$/i, '');

  const blocks = [];
  let id = 0;
  const add = (type, tokens, extra) => {
    blocks.push(Object.assign({ id: id += 1, type, tokens, len: tokensLen(tokens) }, extra || {}));
  };

  if (title) add('title', tokenize(title));
  if (author) add('author', tokenize(author));
  if (title || author) add('break', []);

  let prevBlank = true;
  for (const rawLine of lines) {
    let line = rawLine.replace(/\s+$/, '');
    if (!line.trim()) {
      if (!prevBlank) add('blank', []);
      prevBlank = true;
      continue;
    }
    prevBlank = false;

    if (/［＃改ページ］/.test(line)) { add('break', []); continue; }

    const heading = line.match(/［＃「([^」]+)」は(?:大|中|小)見出し］/);
    if (heading) { add('h', tokenize(heading[1])); continue; }

    const link = line.trim().match(/^［＃リンク「([^」]+)」(https?:\/\/[^］\s]+)］$/);
    if (link) { add('p', [{ t: 'link', s: link[1], href: link[2] }]); continue; }

    line = line
      .replace(/※［＃[^］]*］/g, '〓')   // 外字注記は〓で示す
      .replace(/［＃[^］]*］/g, '');       // その他の注記は落とす
    if (!line.trim()) continue;

    let noIndent = false;
    if (line.startsWith('　')) { noIndent = true; line = line.slice(1); }
    add('p', tokenize(line), { noIndent });
  }
  while (blocks.length && blocks[blocks.length - 1].type === 'blank') blocks.pop();
  return { title, author, blocks };
}

/* デフォルト文: 夏目漱石「吾輩は猫である」一章（青空文庫、著作権切れ）
   末尾に青空文庫へのリンクと底本・入力・校正のクレジットを付けている。 */
const SAMPLE_TEXT = `吾輩は猫である
夏目漱石

-------------------------------------------------------
【テキスト中に現れる記号について】

《》：ルビ
（例）吾輩《わがはい》

｜：ルビの付く文字列の始まりを特定する記号
（例）一番｜獰悪《どうあく》

［＃］：入力者注　主に外字の説明や、傍点の位置の指定
　　　（数字は、JIS X 0213の面区点番号またはUnicode、底本のページと行数）
（例）※［＃「言＋墟のつくり」、第4水準2-88-74］

〔〕：アクセント分解された欧文をかこむ
（例）〔Quid aliud est mulier nisi amicitiae& inimica〕
アクセント分解についての詳細は下記URLを参照してください
http://www.aozora.gr.jp/accent_separation.html
-------------------------------------------------------

［＃８字下げ］一［＃「一」は中見出し］

　吾輩《わがはい》は猫である。名前はまだ無い。
　どこで生れたかとんと見当《けんとう》がつかぬ。何でも薄暗いじめじめした所でニャーニャー泣いていた事だけは記憶している。吾輩はここで始めて人間というものを見た。しかもあとで聞くとそれは書生という人間中で一番｜獰悪《どうあく》な種族であったそうだ。この書生というのは時々我々を捕《つかま》えて煮《に》て食うという話である。しかしその当時は何という考もなかったから別段恐しいとも思わなかった。ただ彼の掌《てのひら》に載せられてスーと持ち上げられた時何だかフワフワした感じがあったばかりである。掌の上で少し落ちついて書生の顔を見たのがいわゆる人間というものの見始《みはじめ》であろう。この時妙なものだと思った感じが今でも残っている。第一毛をもって装飾されべきはずの顔がつるつるしてまるで薬缶《やかん》だ。その後《ご》猫にもだいぶ逢《あ》ったがこんな片輪《かたわ》には一度も出会《でく》わした事がない。のみならず顔の真中があまりに突起している。そうしてその穴の中から時々ぷうぷうと煙《けむり》を吹く。どうも咽《む》せぽくて実に弱った。これが人間の飲む煙草《たばこ》というものである事はようやくこの頃知った。
　この書生の掌の裏《うち》でしばらくはよい心持に坐っておったが、しばらくすると非常な速力で運転し始めた。書生が動くのか自分だけが動くのか分らないが無暗《むやみ》に眼が廻る。胸が悪くなる。到底《とうてい》助からないと思っていると、どさりと音がして眼から火が出た。それまでは記憶しているがあとは何の事やらいくら考え出そうとしても分らない。
　ふと気が付いて見ると書生はいない。たくさんおった兄弟が一｜疋《ぴき》も見えぬ。肝心《かんじん》の母親さえ姿を隠してしまった。その上｜今《いま》までの所とは違って無暗《むやみ》に明るい。眼を明いていられぬくらいだ。はてな何でも容子《ようす》がおかしいと、のそのそ這《は》い出して見ると非常に痛い。吾輩は藁《わら》の上から急に笹原の中へ棄てられたのである。
　ようやくの思いで笹原を這い出すと向うに大きな池がある。吾輩は池の前に坐ってどうしたらよかろうと考えて見た。別にこれという分別《ふんべつ》も出ない。しばらくして泣いたら書生がまた迎に来てくれるかと考え付いた。ニャー、ニャーと試みにやって見たが誰も来ない。そのうち池の上をさらさらと風が渡って日が暮れかかる。腹が非常に減って来た。泣きたくても声が出ない。仕方がない、何でもよいから食物《くいもの》のある所まであるこうと決心をしてそろりそろりと池を左《ひだ》りに廻り始めた。どうも非常に苦しい。そこを我慢して無理やりに這《は》って行くとようやくの事で何となく人間臭い所へ出た。ここへ這入《はい》ったら、どうにかなると思って竹垣の崩《くず》れた穴から、とある邸内にもぐり込んだ。縁は不思議なもので、もしこの竹垣が破れていなかったなら、吾輩はついに路傍《ろぼう》に餓死《がし》したかも知れんのである。一樹の蔭とはよく云《い》ったものだ。この垣根の穴は今日《こんにち》に至るまで吾輩が隣家《となり》の三毛を訪問する時の通路になっている。さて邸《やしき》へは忍び込んだもののこれから先どうして善《い》いか分らない。そのうちに暗くなる、腹は減る、寒さは寒し、雨が降って来るという始末でもう一刻の猶予《ゆうよ》が出来なくなった。仕方がないからとにかく明るくて暖かそうな方へ方へとあるいて行く。今から考えるとその時はすでに家の内に這入っておったのだ。ここで吾輩は彼《か》の書生以外の人間を再び見るべき機会に遭遇《そうぐう》したのである。第一に逢ったのがおさんである。これは前の書生より一層乱暴な方で吾輩を見るや否やいきなり頸筋《くびすじ》をつかんで表へ抛《ほう》り出した。いやこれは駄目だと思ったから眼をねぶって運を天に任せていた。しかしひもじいのと寒いのにはどうしても我慢が出来ん。吾輩は再びおさんの隙《すき》を見て台所へ這《は》い上《あが》った。すると間もなくまた投げ出された。吾輩は投げ出されては這い上り、這い上っては投げ出され、何でも同じ事を四五遍繰り返したのを記憶している。その時におさんと云う者はつくづくいやになった。この間おさんの三馬《さんま》を偸《ぬす》んでこの返報をしてやってから、やっと胸の痞《つかえ》が下りた。吾輩が最後につまみ出されようとしたときに、この家《うち》の主人が騒々しい何だといいながら出て来た。下女は吾輩をぶら下げて主人の方へ向けてこの宿《やど》なしの小猫がいくら出しても出しても御台所《おだいどころ》へ上《あが》って来て困りますという。主人は鼻の下の黒い毛を撚《ひね》りながら吾輩の顔をしばらく眺《なが》めておったが、やがてそんなら内へ置いてやれといったまま奥へ這入《はい》ってしまった。主人はあまり口を聞かぬ人と見えた。下女は口惜《くや》しそうに吾輩を台所へ抛《ほう》り出した。かくして吾輩はついにこの家《うち》を自分の住家《すみか》と極《き》める事にしたのである。
　吾輩の主人は滅多《めった》に吾輩と顔を合せる事がない。職業は教師だそうだ。学校から帰ると終日書斎に這入ったぎりほとんど出て来る事がない。家のものは大変な勉強家だと思っている。当人も勉強家であるかのごとく見せている。しかし実際はうちのものがいうような勤勉家ではない。吾輩は時々忍び足に彼の書斎を覗《のぞ》いて見るが、彼はよく昼寝《ひるね》をしている事がある。時々読みかけてある本の上に涎《よだれ》をたらしている。彼は胃弱で皮膚の色が淡黄色《たんこうしょく》を帯びて弾力のない不活溌《ふかっぱつ》な徴候をあらわしている。その癖に大飯を食う。大飯を食った後《あと》でタカジヤスターゼを飲む。飲んだ後で書物をひろげる。二三ページ読むと眠くなる。涎を本の上へ垂らす。これが彼の毎夜繰り返す日課である。吾輩は猫ながら時々考える事がある。教師というものは実に楽《らく》なものだ。人間と生れたら教師となるに限る。こんなに寝ていて勤まるものなら猫にでも出来ぬ事はないと。それでも主人に云わせると教師ほどつらいものはないそうで彼は友達が来る度《たび》に何とかかんとか不平を鳴らしている。
　吾輩がこの家へ住み込んだ当時は、主人以外のものにははなはだ不人望であった。どこへ行っても跳《は》ね付けられて相手にしてくれ手がなかった。いかに珍重されなかったかは、今日《こんにち》に至るまで名前さえつけてくれないのでも分る。吾輩は仕方がないから、出来得る限り吾輩を入れてくれた主人の傍《そば》にいる事をつとめた。朝主人が新聞を読むときは必ず彼の膝《ひざ》の上に乗る。彼が昼寝をするときは必ずその背中《せなか》に乗る。これはあながち主人が好きという訳ではないが別に構い手がなかったからやむを得んのである。その後いろいろ経験の上、朝は飯櫃《めしびつ》の上、夜は炬燵《こたつ》の上、天気のよい昼は椽側《えんがわ》へ寝る事とした。しかし一番心持の好いのは夜《よ》に入《い》ってここのうちの小供の寝床へもぐり込んでいっしょにねる事である。この小供というのは五つと三つで夜になると二人が一つ床へ入《はい》って一間《ひとま》へ寝る。吾輩はいつでも彼等の中間に己《おの》れを容《い》るべき余地を見出《みいだ》してどうにか、こうにか割り込むのであるが、運悪く小供の一人が眼を醒《さ》ますが最後大変な事になる。小供は――ことに小さい方が質《たち》がわるい――猫が来た猫が来たといって夜中でも何でも大きな声で泣き出すのである。すると例の神経胃弱性の主人は必《かなら》ず眼をさまして次の部屋から飛び出してくる。現にせんだってなどは物指《ものさし》で尻ぺたをひどく叩《たた》かれた。
　吾輩は人間と同居して彼等を観察すればするほど、彼等は我儘《わがまま》なものだと断言せざるを得ないようになった。ことに吾輩が時々｜同衾《どうきん》する小供のごときに至っては言語同断《ごんごどうだん》である。自分の勝手な時は人を逆さにしたり、頭へ袋をかぶせたり、抛《ほう》り出したり、へっつい［＃「へっつい」に傍点］の中へ押し込んだりする。しかも吾輩の方で少しでも手出しをしようものなら家内《かない》総がかりで追い廻して迫害を加える。この間もちょっと畳で爪を磨《と》いだら細君が非常に怒《おこ》ってそれから容易に座敷へ入《い》れない。台所の板の間で他《ひと》が顫《ふる》えていても一向《いっこう》平気なものである。吾輩の尊敬する筋向《すじむこう》の白君などは逢《あ》う度毎《たびごと》に人間ほど不人情なものはないと言っておらるる。白君は先日玉のような子猫を四疋｜産《う》まれたのである。ところがそこの家《うち》の書生が三日目にそいつを裏の池へ持って行って四疋ながら棄てて来たそうだ。白君は涙を流してその一部始終を話した上、どうしても我等｜猫族《ねこぞく》が親子の愛を完《まった》くして美しい家族的生活をするには人間と戦ってこれを剿滅《そうめつ》せねばならぬといわれた。一々もっともの議論と思う。また隣りの三毛《みけ》君などは人間が所有権という事を解していないといって大《おおい》に憤慨している。元来我々同族間では目刺《めざし》の頭でも鰡《ぼら》の臍《へそ》でも一番先に見付けたものがこれを食う権利があるものとなっている。もし相手がこの規約を守らなければ腕力に訴えて善《よ》いくらいのものだ。しかるに彼等人間は毫《ごう》もこの観念がないと見えて我等が見付けた御馳走は必ず彼等のために掠奪《りゃくだつ》せらるるのである。彼等はその強力を頼んで正当に吾人が食い得べきものを奪《うば》ってすましている。白君は軍人の家におり三毛君は代言の主人を持っている。吾輩は教師の家に住んでいるだけ、こんな事に関すると両君よりもむしろ楽天である。ただその日その日がどうにかこうにか送られればよい。いくら人間だって、そういつまでも栄える事もあるまい。まあ気を永く猫の時節を待つがよかろう。
　我儘《わがまま》で思い出したからちょっと吾輩の家の主人がこの我儘で失敗した話をしよう。元来この主人は何といって人に勝《すぐ》れて出来る事もないが、何にでもよく手を出したがる。俳句をやってほととぎす［＃「ほととぎす」に傍点］へ投書をしたり、新体詩を明星［＃「明星」に傍点］へ出したり、間違いだらけの英文をかいたり、時によると弓に凝《こ》ったり、謡《うたい》を習ったり、またあるときはヴァイオリンなどをブーブー鳴らしたりするが、気の毒な事には、どれもこれも物になっておらん。その癖やり出すと胃弱の癖にいやに熱心だ。後架《こうか》の中で謡をうたって、近所で後架先生《こうかせんせい》と渾名《あだな》をつけられているにも関せず一向《いっこう》平気なもので、やはりこれは平《たいら》の宗盛《むねもり》にて候《そうろう》を繰返している。みんながそら宗盛だと吹き出すくらいである。この主人がどういう考になったものか吾輩の住み込んでから一月ばかり後《のち》のある月の月給日に、大きな包みを提《さ》げてあわただしく帰って来た。何を買って来たのかと思うと水彩絵具と毛筆とワットマンという紙で今日から謡や俳句をやめて絵をかく決心と見えた。果して翌日から当分の間というものは毎日毎日書斎で昼寝もしないで絵ばかりかいている。しかしそのかき上げたものを見ると何をかいたものやら誰にも鑑定がつかない。当人もあまり甘《うま》くないと思ったものか、ある日その友人で美学とかをやっている人が来た時に下《しも》のような話をしているのを聞いた。
「どうも甘《うま》くかけないものだね。人のを見ると何でもないようだが自《みずか》ら筆をとって見ると今更《いまさら》のようにむずかしく感ずる」これは主人の述懐《じゅっかい》である。なるほど詐《いつわ》りのない処だ。彼の友は金縁の眼鏡越《めがねごし》に主人の顔を見ながら、「そう初めから上手にはかけないさ、第一室内の想像ばかりで画《え》がかける訳のものではない。昔《むか》し以太利《イタリー》の大家アンドレア・デル・サルトが言った事がある。画をかくなら何でも自然その物を写せ。天に星辰《せいしん》あり。地に露華《ろか》あり。飛ぶに禽《とり》あり。走るに獣《けもの》あり。池に金魚あり。枯木《こぼく》に寒鴉《かんあ》あり。自然はこれ一幅の大活画《だいかつが》なりと。どうだ君も画らしい画をかこうと思うならちと写生をしたら」
「へえアンドレア・デル・サルトがそんな事をいった事があるかい。ちっとも知らなかった。なるほどこりゃもっともだ。実にその通りだ」と主人は無暗《むやみ》に感心している。金縁の裏には嘲《あざ》けるような笑《わらい》が見えた。
　その翌日吾輩は例のごとく椽側《えんがわ》に出て心持善く昼寝《ひるね》をしていたら、主人が例になく書斎から出て来て吾輩の後《うし》ろで何かしきりにやっている。ふと眼が覚《さ》めて何をしているかと一分《いちぶ》ばかり細目に眼をあけて見ると、彼は余念もなくアンドレア・デル・サルトを極《き》め込んでいる。吾輩はこの有様を見て覚えず失笑するのを禁じ得なかった。彼は彼の友に揶揄《やゆ》せられたる結果としてまず手初めに吾輩を写生しつつあるのである。吾輩はすでに十分《じゅうぶん》寝た。欠伸《あくび》がしたくてたまらない。しかしせっかく主人が熱心に筆を執《と》っているのを動いては気の毒だと思って、じっと辛棒《しんぼう》しておった。彼は今吾輩の輪廓をかき上げて顔のあたりを色彩《いろど》っている。吾輩は自白する。吾輩は猫として決して上乗の出来ではない。背といい毛並といい顔の造作といいあえて他の猫に勝《まさ》るとは決して思っておらん。しかしいくら不器量の吾輩でも、今吾輩の主人に描《えが》き出されつつあるような妙な姿とは、どうしても思われない。第一色が違う。吾輩は波斯産《ペルシャさん》の猫のごとく黄を含める淡灰色に漆《うるし》のごとき斑入《ふい》りの皮膚を有している。これだけは誰が見ても疑うべからざる事実と思う。しかるに今主人の彩色を見ると、黄でもなければ黒でもない、灰色でもなければ褐色《とびいろ》でもない、さればとてこれらを交ぜた色でもない。ただ一種の色であるというよりほかに評し方のない色である。その上不思議な事は眼がない。もっともこれは寝ているところを写生したのだから無理もないが眼らしい所さえ見えないから盲猫《めくら》だか寝ている猫だか判然しないのである。吾輩は心中ひそかにいくらアンドレア・デル・サルトでもこれではしようがないと思った。しかしその熱心には感服せざるを得ない。なるべくなら動かずにおってやりたいと思ったが、さっきから小便が催うしている。身内《みうち》の筋肉はむずむずする。最早《もはや》一分も猶予《ゆうよ》が出来ぬ仕儀《しぎ》となったから、やむをえず失敬して両足を前へ存分のして、首を低く押し出してあーあと大《だい》なる欠伸をした。さてこうなって見ると、もうおとなしくしていても仕方がない。どうせ主人の予定は打《ぶ》ち壊《こ》わしたのだから、ついでに裏へ行って用を足《た》そうと思ってのそのそ這い出した。すると主人は失望と怒りを掻《か》き交ぜたような声をして、座敷の中から「この馬鹿野郎」と怒鳴《どな》った。この主人は人を罵《ののし》るときは必ず馬鹿野郎というのが癖である。ほかに悪口の言いようを知らないのだから仕方がないが、今まで辛棒した人の気も知らないで、無暗《むやみ》に馬鹿野郎｜呼《よば》わりは失敬だと思う。それも平生吾輩が彼の背中《せなか》へ乗る時に少しは好い顔でもするならこの漫罵《まんば》も甘んじて受けるが、こっちの便利になる事は何一つ快くしてくれた事もないのに、小便に立ったのを馬鹿野郎とは酷《ひど》い。元来人間というものは自己の力量に慢じてみんな増長している。少し人間より強いものが出て来て窘《いじ》めてやらなくてはこの先どこまで増長するか分らない。
　我儘《わがまま》もこのくらいなら我慢するが吾輩は人間の不徳についてこれよりも数倍悲しむべき報道を耳にした事がある。
　吾輩の家の裏に十坪ばかりの茶園《ちゃえん》がある。広くはないが瀟洒《さっぱり》とした心持ち好く日の当《あた》る所だ。うちの小供があまり騒いで楽々昼寝の出来ない時や、あまり退屈で腹加減のよくない折などは、吾輩はいつでもここへ出て浩然《こうぜん》の気を養うのが例である。ある小春の穏かな日の二時頃であったが、吾輩は昼飯後《ちゅうはんご》快よく一睡した後《のち》、運動かたがたこの茶園へと歩《ほ》を運ばした。茶の木の根を一本一本嗅ぎながら、西側の杉垣のそばまでくると、枯菊を押し倒してその上に大きな猫が前後不覚に寝ている。彼は吾輩の近づくのも一向《いっこう》心付かざるごとく、また心付くも無頓着なるごとく、大きな鼾《いびき》をして長々と体を横《よこた》えて眠っている。他《ひと》の庭内に忍び入りたるものがかくまで平気に睡《ねむ》られるものかと、吾輩は窃《ひそ》かにその大胆なる度胸に驚かざるを得なかった。彼は純粋の黒猫である。わずかに午《ご》を過ぎたる太陽は、透明なる光線を彼の皮膚の上に抛《な》げかけて、きらきらする柔毛《にこげ》の間より眼に見えぬ炎でも燃《も》え出《い》ずるように思われた。彼は猫中の大王とも云うべきほどの偉大なる体格を有している。吾輩の倍はたしかにある。吾輩は嘆賞の念と、好奇の心に前後を忘れて彼の前に佇立《ちょりつ》して余念もなく眺《なが》めていると、静かなる小春の風が、杉垣の上から出たる梧桐《ごとう》の枝を軽《かろ》く誘ってばらばらと二三枚の葉が枯菊の茂みに落ちた。大王はかっとその真丸《まんまる》の眼を開いた。今でも記憶している。その眼は人間の珍重する琥珀《こはく》というものよりも遥《はる》かに美しく輝いていた。彼は身動きもしない。双眸《そうぼう》の奥から射るごとき光を吾輩の矮小《わいしょう》なる額《ひたい》の上にあつめて、御めえ［＃「御めえ」に傍点］は一体何だと云った。大王にしては少々言葉が卑《いや》しいと思ったが何しろその声の底に犬をも挫《ひ》しぐべき力が籠《こも》っているので吾輩は少なからず恐れを抱《いだ》いた。しかし挨拶《あいさつ》をしないと険呑《けんのん》だと思ったから「吾輩は猫である。名前はまだない」となるべく平気を装《よそお》って冷然と答えた。しかしこの時吾輩の心臓はたしかに平時よりも烈しく鼓動しておった。彼は大《おおい》に軽蔑《けいべつ》せる調子で「何、猫だ？　猫が聞いてあきれらあ。全《ぜん》てえどこに住んでるんだ」随分｜傍若無人《ぼうじゃくぶじん》である。「吾輩はここの教師の家《うち》にいるのだ」「どうせそんな事だろうと思った。いやに瘠《や》せてるじゃねえか」と大王だけに気焔《きえん》を吹きかける。言葉付から察するとどうも良家の猫とも思われない。しかしその膏切《あぶらぎ》って肥満しているところを見ると御馳走を食ってるらしい、豊かに暮しているらしい。吾輩は「そう云う君は一体誰だい」と聞かざるを得なかった。「己《お》れあ車屋の黒《くろ》よ」昂然《こうぜん》たるものだ。車屋の黒はこの近辺で知らぬ者なき乱暴猫である。しかし車屋だけに強いばかりでちっとも教育がないからあまり誰も交際しない。同盟敬遠主義の的《まと》になっている奴だ。吾輩は彼の名を聞いて少々尻こそばゆき感じを起すと同時に、一方では少々｜軽侮《けいぶ》の念も生じたのである。吾輩はまず彼がどのくらい無学であるかを試《ため》してみようと思って左《さ》の問答をして見た。
「一体車屋と教師とはどっちがえらいだろう」
「車屋の方が強いに極《きま》っていらあな。御めえ［＃「御めえ」に傍点］のうち［＃「うち」に傍点］の主人を見ねえ、まるで骨と皮ばかりだぜ」
「君も車屋の猫だけに大分《だいぶ》強そうだ。車屋にいると御馳走《ごちそう》が食えると見えるね」
「何《なあ》におれ［＃「おれ」に傍点］なんざ、どこの国へ行ったって食い物に不自由はしねえつもりだ。御めえ［＃「御めえ」に傍点］なんかも茶畠《ちゃばたけ》ばかりぐるぐる廻っていねえで、ちっと己《おれ》の後《あと》へくっ付いて来て見ねえ。一と月とたたねえうちに見違えるように太れるぜ」
「追ってそう願う事にしよう。しかし家《うち》は教師の方が車屋より大きいのに住んでいるように思われる」
「箆棒《べらぼう》め、うちなんかいくら大きくたって腹の足《た》しになるもんか」
　彼は大《おおい》に肝癪《かんしゃく》に障《さわ》った様子で、寒竹《かんちく》をそいだような耳をしきりとぴく付かせてあららかに立ち去った。吾輩が車屋の黒と知己《ちき》になったのはこれからである。
　その後《ご》吾輩は度々《たびたび》黒と邂逅《かいこう》する。邂逅する毎《ごと》に彼は車屋相当の気焔《きえん》を吐く。先に吾輩が耳にしたという不徳事件も実は黒から聞いたのである。
　或る日例のごとく吾輩と黒は暖かい茶畠《ちゃばたけ》の中で寝転《ねころ》びながらいろいろ雑談をしていると、彼はいつもの自慢話《じまんばな》しをさも新しそうに繰り返したあとで、吾輩に向って下《しも》のごとく質問した。「御めえ［＃「御めえ」に傍点］は今までに鼠を何匹とった事がある」智識は黒よりも余程発達しているつもりだが腕力と勇気とに至っては到底《とうてい》黒の比較にはならないと覚悟はしていたものの、この問に接したる時は、さすがに極《きま》りが善《よ》くはなかった。けれども事実は事実で詐《いつわ》る訳には行かないから、吾輩は「実はとろうとろうと思ってまだ捕《と》らない」と答えた。黒は彼の鼻の先からぴんと突張《つっぱ》っている長い髭《ひげ》をびりびりと震《ふる》わせて非常に笑った。元来黒は自慢をする丈《だけ》にどこか足りないところがあって、彼の気焔《きえん》を感心したように咽喉《のど》をころころ鳴らして謹聴していればはなはだ御《ぎょ》しやすい猫である。吾輩は彼と近付になってから直《すぐ》にこの呼吸を飲み込んだからこの場合にもなまじい己《おの》れを弁護してますます形勢をわるくするのも愚《ぐ》である、いっその事彼に自分の手柄話をしゃべらして御茶を濁すに若《し》くはないと思案を定《さだ》めた。そこでおとなしく「君などは年が年であるから大分《だいぶん》とったろう」とそそのかして見た。果然彼は墻壁《しょうへき》の欠所《けっしょ》に吶喊《とっかん》して来た。「たんとでもねえが三四十はとったろう」とは得意気なる彼の答であった。彼はなお語をつづけて「鼠の百や二百は一人でいつでも引き受けるがいたち［＃「いたち」に傍点］ってえ奴は手に合わねえ。一度いたち［＃「いたち」に傍点］に向って酷《ひど》い目に逢《あ》った」「へえなるほど」と相槌《あいづち》を打つ。黒は大きな眼をぱちつかせて云う。「去年の大掃除の時だ。うちの亭主が石灰《いしばい》の袋を持って椽《えん》の下へ這《は》い込んだら御めえ［＃「御めえ」に傍点］大きないたち［＃「いたち」に傍点］の野郎が面喰《めんくら》って飛び出したと思いねえ」「ふん」と感心して見せる。「いたち［＃「いたち」に傍点］ってけども何鼠の少し大きいぐれえのものだ。こん畜生《ちきしょう》って気で追っかけてとうとう泥溝《どぶ》の中へ追い込んだと思いねえ」「うまくやったね」と喝采《かっさい》してやる。「ところが御めえ［＃「御めえ」に傍点］いざってえ段になると奴め最後《さいご》っ屁《ぺ》をこきゃがった。臭《くせ》えの臭くねえのってそれからってえものはいたち［＃「いたち」に傍点］を見ると胸が悪くならあ」彼はここに至ってあたかも去年の臭気を今《いま》なお感ずるごとく前足を揚げて鼻の頭を二三遍なで廻わした。吾輩も少々気の毒な感じがする。ちっと景気を付けてやろうと思って「しかし鼠なら君に睨《にら》まれては百年目だろう。君はあまり鼠を捕《と》るのが名人で鼠ばかり食うものだからそんなに肥って色つやが善いのだろう」黒の御機嫌をとるためのこの質問は不思議にも反対の結果を呈出《ていしゅつ》した。彼は喟然《きぜん》として大息《たいそく》していう。「考《かん》げえるとつまらねえ。いくら稼いで鼠をとったって――一てえ人間ほどふてえ奴は世の中にいねえぜ。人のとった鼠をみんな取り上げやがって交番へ持って行きゃあがる。交番じゃ誰が捕《と》ったか分らねえからそのたんび［＃「たんび」に傍点］に五銭ずつくれるじゃねえか。うちの亭主なんか己《おれ》の御蔭でもう壱円五十銭くらい儲《もう》けていやがる癖に、碌《ろく》なものを食わせた事もありゃしねえ。おい人間てものあ体《てい》の善《い》い泥棒だぜ」さすが無学の黒もこのくらいの理窟《りくつ》はわかると見えてすこぶる怒《おこ》った容子《ようす》で背中の毛を逆立《さかだ》てている。吾輩は少々気味が悪くなったから善い加減にその場を胡魔化《ごまか》して家《うち》へ帰った。この時から吾輩は決して鼠をとるまいと決心した。しかし黒の子分になって鼠以外の御馳走を猟《あさ》ってあるく事もしなかった。御馳走を食うよりも寝ていた方が気楽でいい。教師の家《うち》にいると猫も教師のような性質になると見える。要心しないと今に胃弱になるかも知れない。
　教師といえば吾輩の主人も近頃に至っては到底《とうてい》水彩画において望《のぞみ》のない事を悟ったものと見えて十二月一日の日記にこんな事をかきつけた。
［＃ここから２字下げ］
○○と云う人に今日の会で始めて出逢《であ》った。あの人は大分《だいぶ》放蕩《ほうとう》をした人だと云うがなるほど通人《つうじん》らしい風采《ふうさい》をしている。こう云う質《たち》の人は女に好かれるものだから○○が放蕩をしたと云うよりも放蕩をするべく余儀なくせられたと云うのが適当であろう。あの人の妻君は芸者だそうだ、羨《うらや》ましい事である。元来放蕩家を悪くいう人の大部分は放蕩をする資格のないものが多い。また放蕩家をもって自任する連中のうちにも、放蕩する資格のないものが多い。これらは余儀なくされないのに無理に進んでやるのである。あたかも吾輩の水彩画に於けるがごときもので到底卒業する気づかいはない。しかるにも関せず、自分だけは通人だと思って済《すま》している。料理屋の酒を飲んだり待合へ這入《はい》るから通人となり得るという論が立つなら、吾輩も一廉《ひとかど》の水彩画家になり得る理窟《りくつ》だ。吾輩の水彩画のごときはかかない方がましであると同じように、愚昧《ぐまい》なる通人よりも山出しの大野暮《おおやぼ》の方が遥《はる》かに上等だ。
［＃ここで字下げ終わり］
　通人論《つうじんろん》はちょっと首肯《しゅこう》しかねる。また芸者の妻君を羨しいなどというところは教師としては口にすべからざる愚劣の考であるが、自己の水彩画における批評眼だけはたしかなものだ。主人はかくのごとく自知《じち》の明《めい》あるにも関せずその自惚心《うぬぼれしん》はなかなか抜けない。中二日《なかふつか》置いて十二月四日の日記にこんな事を書いている。
［＃ここから２字下げ］
昨夜《ゆうべ》は僕が水彩画をかいて到底物にならんと思って、そこらに抛《ほう》って置いたのを誰かが立派な額にして欄間《らんま》に懸《か》けてくれた夢を見た。さて額になったところを見ると我ながら急に上手になった。非常に嬉しい。これなら立派なものだと独《ひと》りで眺め暮らしていると、夜が明けて眼が覚《さ》めてやはり元の通り下手である事が朝日と共に明瞭になってしまった。
［＃ここで字下げ終わり］
　主人は夢の裡《うち》まで水彩画の未練を背負《しょ》ってあるいていると見える。これでは水彩画家は無論｜夫子《ふうし》の所謂《いわゆる》通人にもなれない質《たち》だ。
　主人が水彩画を夢に見た翌日例の金縁｜眼鏡《めがね》の美学者が久し振りで主人を訪問した。彼は座につくと劈頭《へきとう》第一に「画《え》はどうかね」と口を切った。主人は平気な顔をして「君の忠告に従って写生を力《つと》めているが、なるほど写生をすると今まで気のつかなかった物の形や、色の精細な変化などがよく分るようだ。西洋では昔《むか》しから写生を主張した結果｜今日《こんにち》のように発達したものと思われる。さすがアンドレア・デル・サルトだ」と日記の事はおくび［＃「おくび」に傍点］にも出さないで、またアンドレア・デル・サルトに感心する。美学者は笑いながら「実は君、あれは出鱈目《でたらめ》だよ」と頭を掻《か》く。「何が」と主人はまだ※［＃「言＋墟のつくり」、第4水準2-88-74］《いつ》わられた事に気がつかない。「何がって君のしきりに感服しているアンドレア・デル・サルトさ。あれは僕のちょっと捏造《ねつぞう》した話だ。君がそんなに真面目《まじめ》に信じようとは思わなかったハハハハ」と大喜悦の体《てい》である。吾輩は椽側でこの対話を聞いて彼の今日の日記にはいかなる事が記《しる》さるるであろうかと予《あらかじ》め想像せざるを得なかった。この美学者はこんな好《いい》加減な事を吹き散らして人を担《かつ》ぐのを唯一の楽《たのしみ》にしている男である。彼はアンドレア・デル・サルト事件が主人の情線《じょうせん》にいかなる響を伝えたかを毫《ごう》も顧慮せざるもののごとく得意になって下《しも》のような事を饒舌《しゃべ》った。「いや時々｜冗談《じょうだん》を言うと人が真《ま》に受けるので大《おおい》に滑稽的《こっけいてき》美感を挑撥《ちょうはつ》するのは面白い。せんだってある学生にニコラス・ニックルベーがギボンに忠告して彼の一世の大著述なる仏国革命史を仏語で書くのをやめにして英文で出版させたと言ったら、その学生がまた馬鹿に記憶の善い男で、日本文学会の演説会で真面目に僕の話した通りを繰り返したのは滑稽であった。ところがその時の傍聴者は約百名ばかりであったが、皆熱心にそれを傾聴しておった。それからまだ面白い話がある。せんだって或る文学者のいる席でハリソンの歴史小説セオファーノの話《はな》しが出たから僕はあれは歴史小説の中《うち》で白眉《はくび》である。ことに女主人公が死ぬところは鬼気《きき》人を襲うようだと評したら、僕の向うに坐っている知らんと云った事のない先生が、そうそうあすこは実に名文だといった。それで僕はこの男もやはり僕同様この小説を読んでおらないという事を知った」神経胃弱性の主人は眼を丸くして問いかけた。「そんな出鱈目《でたらめ》をいってもし相手が読んでいたらどうするつもりだ」あたかも人を欺《あざむ》くのは差支《さしつかえ》ない、ただ化《ばけ》の皮《かわ》があらわれた時は困るじゃないかと感じたもののごとくである。美学者は少しも動じない。「なにその時《とき》ゃ別の本と間違えたとか何とか云うばかりさ」と云ってけらけら笑っている。この美学者は金縁の眼鏡は掛けているがその性質が車屋の黒に似たところがある。主人は黙って日の出を輪に吹いて吾輩にはそんな勇気はないと云わんばかりの顔をしている。美学者はそれだから画《え》をかいても駄目だという目付で「しかし冗談《じょうだん》は冗談だが画というものは実際むずかしいものだよ、レオナルド・ダ・ヴィンチは門下生に寺院の壁のしみ［＃「しみ」に傍点］を写せと教えた事があるそうだ。なるほど雪隠《せついん》などに這入《はい》って雨の漏る壁を余念なく眺めていると、なかなかうまい模様画が自然に出来ているぜ。君注意して写生して見給えきっと面白いものが出来るから」「また欺《だま》すのだろう」「いえこれだけはたしかだよ。実際奇警な語じゃないか、ダ・ヴィンチでもいいそうな事だあね」「なるほど奇警には相違ないな」と主人は半分降参をした。しかし彼はまだ雪隠で写生はせぬようだ。
　車屋の黒はその後《ご》跛《びっこ》になった。彼の光沢ある毛は漸々《だんだん》色が褪《さ》めて抜けて来る。吾輩が琥珀《こはく》よりも美しいと評した彼の眼には眼脂《めやに》が一杯たまっている。ことに著るしく吾輩の注意を惹《ひ》いたのは彼の元気の消沈とその体格の悪くなった事である。吾輩が例の茶園《ちゃえん》で彼に逢った最後の日、どうだと云って尋ねたら「いたち［＃「いたち」に傍点］の最後屁《さいごっぺ》と肴屋《さかなや》の天秤棒《てんびんぼう》には懲々《こりごり》だ」といった。
　赤松の間に二三段の紅《こう》を綴った紅葉《こうよう》は昔《むか》しの夢のごとく散ってつくばい［＃「つくばい」に傍点］に近く代る代る花弁《はなびら》をこぼした紅白《こうはく》の山茶花《さざんか》も残りなく落ち尽した。三間半の南向の椽側に冬の日脚が早く傾いて木枯《こがらし》の吹かない日はほとんど稀《まれ》になってから吾輩の昼寝の時間も狭《せば》められたような気がする。
　主人は毎日学校へ行く。帰ると書斎へ立て籠《こも》る。人が来ると、教師が厭《いや》だ厭だという。水彩画も滅多にかかない。タカジヤスターゼも功能がないといってやめてしまった。小供は感心に休まないで幼稚園へかよう。帰ると唱歌を歌って、毬《まり》をついて、時々吾輩を尻尾《しっぽ》でぶら下げる。
　吾輩は御馳走《ごちそう》も食わないから別段｜肥《ふと》りもしないが、まずまず健康で跛《びっこ》にもならずにその日その日を暮している。鼠は決して取らない。おさんは未《いま》だに嫌《きら》いである。名前はまだつけてくれないが、欲をいっても際限がないから生涯《しょうがい》この教師の家《うち》で無名の猫で終るつもりだ。


［＃改ページ］
［＃「続きを読む」は大見出し］
　ここまでが「吾輩は猫である」の「一」章です。続きは青空文庫で全文を読めます。ダウンロードしたtxtやzipを、右上の「開く」から選ぶとこのビューアーでも読めます。
［＃リンク「青空文庫『吾輩は猫である』図書カード」https://www.aozora.gr.jp/cards/000148/card789.html］

　底本は「夏目漱石全集1」ちくま文庫、筑摩書房（1987年9月29日第1刷発行）。初出は「ホトトギス」1905年1月ほか。入力は柴田卓治、校正は渡部峰子ほか。1999年9月17日公開、2018年2月5日修正。
　この文章は、インターネットの図書館、青空文庫（https://www.aozora.gr.jp/）で作られました。入力、校正、制作にあたったのは、ボランティアの皆さんです。
`;

/* ---- ファイル読み込み ---- */

function decodeTextBytes(bytes) {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch (e) {
    return new TextDecoder('shift-jis').decode(bytes);
  }
}

/* zipの中から一番大きいtxtを取り出す（青空文庫の配布形式）。 */
async function extractTxtFromZip(buffer) {
  const view = new DataView(buffer);
  const bytes = new Uint8Array(buffer);
  let eocd = -1;
  for (let i = buffer.byteLength - 22; i >= 0; i -= 1) {
    if (view.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('zipとして読めませんでした');
  const count = view.getUint16(eocd + 10, true);
  let offset = view.getUint32(eocd + 16, true);
  let best = null;
  for (let n = 0; n < count; n += 1) {
    if (view.getUint32(offset, true) !== 0x02014b50) break;
    const method = view.getUint16(offset + 10, true);
    const compSize = view.getUint32(offset + 20, true);
    const nameLen = view.getUint16(offset + 28, true);
    const extraLen = view.getUint16(offset + 30, true);
    const commentLen = view.getUint16(offset + 32, true);
    const localOffset = view.getUint32(offset + 42, true);
    const name = new TextDecoder('shift-jis').decode(bytes.slice(offset + 46, offset + 46 + nameLen));
    if (/\.txt$/i.test(name) && (!best || compSize > best.compSize)) {
      best = { name, method, compSize, localOffset };
    }
    offset += 46 + nameLen + extraLen + commentLen;
  }
  if (!best) throw new Error('zipの中にtxtが見つかりませんでした');
  const lo = best.localOffset;
  if (view.getUint32(lo, true) !== 0x04034b50) throw new Error('zipの中身が壊れています');
  const dataStart = lo + 30 + view.getUint16(lo + 26, true) + view.getUint16(lo + 28, true);
  const comp = bytes.slice(dataStart, dataStart + best.compSize);
  if (best.method === 0) return comp;
  if (best.method === 8) {
    if (typeof DecompressionStream === 'undefined') {
      throw new Error('このブラウザではzipを展開できません。txtに展開してから開いてください');
    }
    const stream = new Blob([comp]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  }
  throw new Error('対応していないzip圧縮形式です');
}

/* ---- ページ分割 ---- */

function splitTokens(tokens, maxChars) {
  const head = [];
  const tail = [];
  let used = 0;
  let overflowing = false;
  for (const tok of tokens) {
    if (overflowing) { tail.push(tok); continue; }
    const len = tokenLen(tok);
    if (used + len <= maxChars) { head.push(tok); used += len; continue; }
    overflowing = true;
    if (tok.t === 'text' && used < maxChars) {
      const chars = Array.from(tok.s);
      const take = maxChars - used;
      head.push({ t: 'text', s: chars.slice(0, take).join('') });
      tail.push({ t: 'text', s: chars.slice(take).join('') });
      used = maxChars;
      continue;
    }
    tail.push(tok);
  }
  return { head, tail, headLen: used };
}

function sliceToHtml(slice) {
  const inner = tokensToHtml(slice.tokens);
  if (slice.type === 'title') return '<h2>' + inner + '</h2>';
  if (slice.type === 'author') return '<p class="author">' + inner + '</p>';
  if (slice.type === 'h') return '<h2>' + inner + '</h2>';
  if (slice.type === 'blank') return '<p class="blank">　</p>';
  const cls = (slice.cont || slice.noIndent) ? ' class="no-indent"' : '';
  return '<p' + cls + '>' + inner + '</p>';
}

const state = {
  book: null,
  bookKey: 'sample',
  pages: [],
  toc: [],
  pageIndex: 0,
  settings: { fontSize: 19, lineHeight: 1.9, theme: 'kinari', font: 'mincho' }
};

function pageCapacity(pageEl) {
  const cs = getComputedStyle(pageEl);
  const padX = parseFloat(cs.paddingLeft) + parseFloat(cs.paddingRight);
  const padY = parseFloat(cs.paddingTop) + parseFloat(cs.paddingBottom);
  const contentW = pageEl.clientWidth - padX;
  const contentH = pageEl.clientHeight - padY;
  const { fontSize, lineHeight } = state.settings;
  const charsPerLine = Math.max(5, Math.floor(contentH / (fontSize * 1.04)));
  const lines = Math.max(3, Math.floor(contentW / (fontSize * lineHeight)));
  // 溢れはpaginate側で実測して次ページへ送るので、ここでは目いっぱい入れる。
  // 減らすと右から詰める縦書きでは余りが左端に寄って余白が広く見える。
  return { charsPerLine, lines, capacity: charsPerLine * lines };
}

function paginate(pageEl) {
  const { charsPerLine, capacity } = pageCapacity(pageEl);
  const queue = state.book.blocks.map((b) => ({
    blockId: b.id, type: b.type, tokens: b.tokens, start: 0, cont: false, noIndent: b.noIndent
  }));
  const pages = [];

  while (queue.length) {
    const chunk = [];
    let count = 0;
    while (queue.length && count < capacity) {
      const item = queue[0];
      if (item.type === 'break') {
        queue.shift();
        if (chunk.length) break;
        continue;
      }
      if ((item.type === 'h' || item.type === 'title') && chunk.length) break;
      if (item.type === 'blank') {
        chunk.push(queue.shift());
        count += Math.ceil(charsPerLine * 0.6);
        continue;
      }
      const len = tokensLen(item.tokens);
      const waste = item.type === 'p'
        ? (charsPerLine - (len % charsPerLine)) % charsPerLine : charsPerLine;
      if (count + len + waste <= capacity || chunk.length === 0 && len <= capacity) {
        chunk.push(queue.shift());
        count += len + waste;
        continue;
      }
      const room = capacity - count;
      if (room < charsPerLine) break;
      const { head, tail, headLen } = splitTokens(item.tokens, room);
      if (!head.length) break;
      chunk.push(Object.assign({}, item, { tokens: head }));
      queue[0] = Object.assign({}, item, {
        tokens: tail, start: item.start + headLen, cont: true
      });
      count = capacity;
    }
    if (!chunk.length) { queue.shift(); continue; }

    // 実測して溢れていたら、末尾を次のページへ送る
    for (let guard = 0; guard < 14; guard += 1) {
      pageEl.innerHTML = chunk.map(sliceToHtml).join('');
      if (pageEl.scrollWidth <= pageEl.clientWidth + 2) break;
      const last = chunk[chunk.length - 1];
      const lastLen = tokensLen(last.tokens);
      if (lastLen <= 12 && chunk.length === 1) break;
      if (lastLen <= 12) {
        queue.unshift(chunk.pop());
        continue;
      }
      const keep = Math.max(10, Math.floor(lastLen * 0.8));
      const { head, tail, headLen } = splitTokens(last.tokens, keep);
      chunk[chunk.length - 1] = Object.assign({}, last, { tokens: head });
      queue.unshift(Object.assign({}, last, {
        tokens: tail, start: last.start + headLen, cont: true
      }));
    }
    pages.push(chunk);
  }
  state.pages = pages.length ? pages : [[]];
  state.toc = [];
  state.pages.forEach((chunk, idx) => {
    chunk.forEach((slice) => {
      if (slice.type === 'h') state.toc.push({ title: tokensPlain(slice.tokens), page: idx });
    });
  });
}

function currentAnchor() {
  const chunk = state.pages[state.pageIndex] || [];
  const first = chunk.find((s) => s.type === 'p' || s.type === 'h');
  return first ? { blockId: first.blockId, start: first.start } : null;
}
function pageForAnchor(anchor) {
  if (!anchor) return 0;
  for (let i = 0; i < state.pages.length; i += 1) {
    for (const slice of state.pages[i]) {
      if (slice.blockId === anchor.blockId &&
          anchor.start >= slice.start &&
          anchor.start < slice.start + Math.max(1, tokensLen(slice.tokens))) return i;
      if (slice.blockId > anchor.blockId) return Math.max(0, i - 1);
    }
  }
  return state.pages.length - 1;
}

/* ---- 最後に読んだ本の保存（閉じて開き直しても続きから） ---- */

function idbOpen() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') { reject(new Error('no idb')); return; }
    const req = indexedDB.open('tategaki-viewer', 1);
    req.onupgradeneeded = () => { req.result.createObjectStore('books'); };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
async function idbOp(mode, fn) {
  const db = await idbOpen();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('books', mode);
    const req = fn(tx.objectStore('books'));
    tx.oncomplete = () => { db.close(); resolve(req ? req.result : undefined); };
    tx.onerror = () => { db.close(); reject(tx.error); };
  });
}
async function saveLastBook(record) {
  try {
    await idbOp('readwrite', (store) => store.put(record, 'last'));
  } catch (e) {
    try { localStorage.setItem('tategaki-last-book', JSON.stringify(record)); } catch (e2) {}
  }
}
async function loadLastBook() {
  try {
    const record = await idbOp('readonly', (store) => store.get('last'));
    if (record && record.text) return record;
  } catch (e) { /* localStorageへ */ }
  try {
    const record = JSON.parse(localStorage.getItem('tategaki-last-book') || 'null');
    if (record && record.text) return record;
  } catch (e) {}
  return null;
}
async function clearLastBook() {
  try { await idbOp('readwrite', (store) => store.delete('last')); } catch (e) {}
  try { localStorage.removeItem('tategaki-last-book'); } catch (e) {}
}

/* ---- 画面 ---- */

function init() {
  const $ = (id) => document.getElementById(id);
  const pageEl = $('page');

  /* 左上の時計（ステータスバーを消す代わり） */
  const updateClock = () => {
    const now = new Date();
    const hh = String(now.getHours()).padStart(2, '0');
    const mm = String(now.getMinutes()).padStart(2, '0');
    $('clock').textContent = hh + ':' + mm;
  };
  updateClock();
  setInterval(updateClock, 5000);
  let toastTimer = null;
  let barsTimer = null;
  const scheduleHideBars = () => {
    clearTimeout(barsTimer);
    barsTimer = setTimeout(() => {
      if ($('settings').hidden && $('toc').hidden) {
        document.body.classList.add('bars-hidden');
      }
    }, 3500);
  };

  const toast = (msg) => {
    const el = $('toast');
    el.textContent = msg;
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.hidden = true; }, 3200);
  };

  try {
    const saved = JSON.parse(localStorage.getItem('tategaki-settings') || 'null');
    if (saved) Object.assign(state.settings, saved);
  } catch (e) { /* 保存が読めなくても続行 */ }

  function applySettings() {
    const s = state.settings;
    document.body.dataset.theme = s.theme;
    document.body.dataset.font = s.font;
    pageEl.style.fontSize = s.fontSize + 'px';
    pageEl.style.lineHeight = String(s.lineHeight);
    $('font-value').textContent = s.fontSize + 'px';
    $('lh-value').textContent = s.lineHeight.toFixed(1);
    document.querySelectorAll('#theme-seg button').forEach((b) =>
      b.setAttribute('aria-pressed', String(b.dataset.theme === s.theme)));
    document.querySelectorAll('#font-seg button').forEach((b) =>
      b.setAttribute('aria-pressed', String(b.dataset.font === s.font)));
    try { localStorage.setItem('tategaki-settings', JSON.stringify(s)); } catch (e) {}
  }

  function render() {
    const chunk = state.pages[state.pageIndex] || [];
    pageEl.innerHTML = chunk.map(sliceToHtml).join('');
    $('book-title').textContent = state.book
      ? state.book.title + (state.book.author ? '　' + state.book.author : '') : '縦書きビューアー';
    $('page-info').textContent = (state.pageIndex + 1) + ' / ' + state.pages.length;
    $('progress-fill').style.width =
      (state.pages.length > 1 ? (state.pageIndex / (state.pages.length - 1)) * 100 : 100) + '%';
    $('btn-toc').hidden = state.toc.length === 0;
    const anchor = currentAnchor();
    if (anchor) {
      try {
        localStorage.setItem('tategaki-bookmark:' + state.bookKey, JSON.stringify(anchor));
      } catch (e) {}
    }
  }

  function repaginate(keepAnchor) {
    const anchor = keepAnchor ? currentAnchor() : null;
    paginate(pageEl);
    state.pageIndex = anchor ? pageForAnchor(anchor) : 0;
    render();
  }

  function loadBook(book, key, restore) {
    state.book = book;
    state.bookKey = key;
    state.pageIndex = 0;
    paginate(pageEl);
    if (restore) {
      try {
        const anchor = JSON.parse(localStorage.getItem('tategaki-bookmark:' + key) || 'null');
        if (anchor) state.pageIndex = pageForAnchor(anchor);
      } catch (e) {}
    }
    render();
  }

  const goNext = () => {
    if (state.pageIndex < state.pages.length - 1) { state.pageIndex += 1; render(); }
    else toast('最後のページです');
  };
  const goPrev = () => {
    if (state.pageIndex > 0) { state.pageIndex -= 1; render(); }
    else toast('最初のページです');
  };

  $('tap-next').addEventListener('click', goNext);
  $('tap-prev').addEventListener('click', goPrev);
  $('tap-center').addEventListener('click', () => {
    clearTimeout(barsTimer);
    document.body.classList.toggle('bars-hidden');
    $('settings').hidden = true;
    $('toc').hidden = true;
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowLeft' || e.key === 'PageDown' || e.key === ' ') { e.preventDefault(); goNext(); }
    if (e.key === 'ArrowRight' || e.key === 'PageUp') { e.preventDefault(); goPrev(); }
    if (e.key === 'm' || e.key === 'M' || e.key === 'Escape') {
      clearTimeout(barsTimer);
      document.body.classList.toggle('bars-hidden');
    }
  });

  let touchX = null;
  document.addEventListener('touchstart', (e) => { touchX = e.touches[0].clientX; }, { passive: true });
  document.addEventListener('touchend', (e) => {
    if (touchX === null) return;
    const dx = e.changedTouches[0].clientX - touchX;
    touchX = null;
    if (dx > 56) goNext();       // 右開き: 右へ払うと次へ
    else if (dx < -56) goPrev();
  }, { passive: true });

  $('btn-settings').addEventListener('click', () => {
    $('toc').hidden = true;
    $('settings').hidden = !$('settings').hidden;
  });
  $('btn-settings-close').addEventListener('click', () => { $('settings').hidden = true; });
  $('font-minus').addEventListener('click', () => {
    state.settings.fontSize = Math.max(14, state.settings.fontSize - 1);
    applySettings(); repaginate(true);
  });
  $('font-plus').addEventListener('click', () => {
    state.settings.fontSize = Math.min(30, state.settings.fontSize + 1);
    applySettings(); repaginate(true);
  });
  $('lh-minus').addEventListener('click', () => {
    state.settings.lineHeight = Math.max(1.5, +(state.settings.lineHeight - 0.1).toFixed(1));
    applySettings(); repaginate(true);
  });
  $('lh-plus').addEventListener('click', () => {
    state.settings.lineHeight = Math.min(2.6, +(state.settings.lineHeight + 0.1).toFixed(1));
    applySettings(); repaginate(true);
  });
  $('theme-seg').addEventListener('click', (e) => {
    if (!e.target.dataset.theme) return;
    state.settings.theme = e.target.dataset.theme;
    applySettings();
  });
  $('font-seg').addEventListener('click', (e) => {
    if (!e.target.dataset.font) return;
    state.settings.font = e.target.dataset.font;
    applySettings(); repaginate(true);
  });

  $('btn-toc').addEventListener('click', () => {
    $('settings').hidden = true;
    const list = $('toc-list');
    list.innerHTML = '';
    state.toc.forEach((entry) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = entry.title;
      b.addEventListener('click', () => {
        state.pageIndex = entry.page;
        $('toc').hidden = true;
        render();
      });
      list.appendChild(b);
    });
    $('toc').hidden = !$('toc').hidden;
  });
  $('btn-toc-close').addEventListener('click', () => { $('toc').hidden = true; });

  let userOpened = false;
  async function openFileData(name, size, buffer) {
    try {
      toast('読み込んでいます…');
      const bytes = /\.zip$/i.test(name)
        ? await extractTxtFromZip(buffer)
        : new Uint8Array(buffer);
      const text = decodeTextBytes(bytes);
      const book = parseAozora(text, name);
      if (!book.blocks.some((b) => b.type === 'p')) throw new Error('本文が見つかりませんでした');
      userOpened = true;
      loadBook(book, name + ':' + size, true);
      saveLastBook({ name, size, text });
      document.body.classList.remove('bars-hidden');
      toast('「' + book.title + '」を開きました。画面の真ん中タップでメニュー');
      scheduleHideBars();
    } catch (err) {
      toast(err && err.message ? err.message : 'ファイルを開けませんでした');
    }
  }
  async function openFile(file) {
    openFileData(file.name, file.size, await file.arrayBuffer());
  }

  /* Androidアプリ側から渡されたファイル（他アプリで開く／共有）を受け取る */
  window.__tategakiOpenPending = () => {
    try {
      if (!window.AndroidBridge) return;
      const json = window.AndroidBridge.consumePendingFile();
      if (!json) return;
      const record = JSON.parse(json);
      const binary = atob(record.base64);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
      userOpened = true;
      openFileData(record.name, record.size, bytes.buffer);
    } catch (e) {
      toast('ファイルを開けませんでした');
    }
  };
  /* Androidの戻るボタン: 設定・目次・メニューを閉じる。閉じるものがなければ false */
  window.__tategakiBack = () => {
    if (!$('settings').hidden || !$('toc').hidden) {
      $('settings').hidden = true;
      $('toc').hidden = true;
      return true;
    }
    if (!document.body.classList.contains('bars-hidden')) {
      document.body.classList.add('bars-hidden');
      return true;
    }
    return false;
  };

  /* WEB版: ファイル関連付けで開かれたtxt/zipを受け取る */
  if ('launchQueue' in window && window.launchQueue.setConsumer) {
    window.launchQueue.setConsumer(async (params) => {
      if (!params.files || !params.files.length) return;
      const file = await params.files[0].getFile();
      userOpened = true;
      openFile(file);
    });
  }

  $('btn-open').addEventListener('click', () => $('file-input').click());
  $('file-input').addEventListener('change', (e) => {
    if (e.target.files[0]) openFile(e.target.files[0]);
    e.target.value = '';
  });
  document.addEventListener('dragover', (e) => e.preventDefault());
  document.addEventListener('drop', (e) => {
    e.preventDefault();
    if (e.dataTransfer.files[0]) openFile(e.dataTransfer.files[0]);
  });

  let resizeTimer = null;
  window.addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => repaginate(true), 180);
  });

  $('btn-restart').addEventListener('click', () => {
    state.pageIndex = 0;
    $('settings').hidden = true;
    render();
  });
  $('btn-sample').addEventListener('click', () => {
    userOpened = true;
    clearLastBook();
    $('settings').hidden = true;
    loadBook(parseAozora(SAMPLE_TEXT, 'sample.txt'), 'sample', false);
  });

  applySettings();
  loadBook(parseAozora(SAMPLE_TEXT, 'sample.txt'), 'sample', false);
  window.__tategakiOpenPending();
  loadLastBook().then((record) => {
    if (!record || userOpened) return;
    const book = parseAozora(record.text, record.name);
    if (!book.blocks.some((b) => b.type === 'p')) return;
    loadBook(book, record.name + ':' + record.size, true);
    toast('「' + book.title + '」の続きから開きました。真ん中タップでメニュー');
    scheduleHideBars();
  });
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
  /* WEB版のみオフライン保存を有効化（Androidアプリ内では使わない） */
  if (!window.AndroidBridge && 'serviceWorker' in navigator &&
      (location.protocol === 'https:' || location.hostname === 'localhost')) {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
}
if (typeof module !== 'undefined' && module.exports) {
  module.exports = { tokenize, tokensPlain, parseAozora, decodeTextBytes, splitTokens, extractTxtFromZip, SAMPLE_TEXT };
}
