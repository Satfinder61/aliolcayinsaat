/* Footer sokağı canlı: seyreden arabalar, yürüyen yayalar, gündüz uçan kuşlar ve kelebekler manzara görselinin üstünde
   WebGL2 ile çizilir.
   Sabit sahne Blender görselinde (araclar/blender/sokak.py). Aynı betiğin ürettiği derinlik haritası önce derinlik
   tamponuna (img/manzara-derinlik.webp) yazılır: ağacın, direğin, duvarın, park etmiş arabanın arkasında kalan parçalar örtülür.
   img/manzara-sokak.json: kamera, güneş, lambalar, yürüyüş rotaları, şeritler, sabit sahnenin rotaya düşen gölgesi.
   Işık katsayıları Blender'da beyaz küplerle ölçüldü (gündüz, gece, tek lamba); sahnenin ışığı değişirse yeniden ölçülmeli.
   Hareket azaltma açıksa tek kare çizilir, akmaz. WebGL2 yoksa yalnız görsel kalır. */
(function () {
  'use strict';
  var kap = document.querySelector('.alt__manzara');
  if (!kap || !window.WebGL2RenderingContext || !('IntersectionObserver' in window)) return;
  var azalt = matchMedia('(prefers-reduced-motion: reduce)').matches;
  var kok = document.documentElement;

  function lin(h) {
    return [1, 3, 5].map(function (i) { var c = parseInt(h.substr(i, 2), 16) / 255; return c <= .04045 ? c / 12.92 : Math.pow((c + .055) / 1.055, 2.4); });
  }
  var R = {}; function renk(h) { return R[h] || (R[h] = lin(h)); }
  function rnd(a, b) { return a + Math.random() * (b - a); }
  function sec(d) { return d[Math.floor(Math.random() * d.length)]; }

  // ölçülen ışık: k = a0 + a1·n.z + güneş·max(0, n·g) (+ gece lambalar); albedo × k doğrusal, sonra sRGB
  var ISIK = {
    gunduz: { a0: [.745, .801, .856], a1: [.033, .035, .034], gs: [1.02, .863, .71], sis: renk('#ebe7df'), lamba: 0 },
    gece: { a0: [.005, .0056, .012], a1: [.0009, .001, .0015], gs: [.025, .037, .061], sis: renk('#1c2439'), lamba: 5.3 }
  };
  var GOLGE_A = .4;                                  // güneş gölgesinde zemin ~%60 parlaklıkta kalır

  var UST = ['#2f3a56', '#a5553a', '#e8dfcc', '#6b7046', '#c9a24a', '#6e2f37', '#b08a5a', '#efede8', '#b86b4b', '#4a5d7a', '#2a2b2e', '#d0503c'];
  var ALT = ['#8d9096', '#2f3a56', '#4a5d7a', '#2a2b2e', '#e8dfcc', '#6b7046'];
  var TEN = ['#e3bd9a', '#c99a78', '#a8754f', '#8a5a3c'], SAC = ['#2b211b', '#5a3d2b', '#8a6a42', '#b8b2a8'];
  var TUY = ['#c9a063', '#efece6', '#2b2a29', '#7a5236'];
  var BOYA = ['#e8e8e6', '#e8e8e6', '#a9adb2', '#26282c', '#7d8ea3', '#5b2f33'];
  var CAM = '#1f2b3c', TEKER = '#1c1c1e';

  // --- örnek tamponu: birim küp başına dönüşüm (3 satır), renk + tür, (saydamlık, zemin kotu, güneş) ---
  var MAKS = 2400, B = new Float32Array(MAKS * 20), nB = 0;
  var EK = [1, 0, 1];                                // o an çizilen nesnenin saydamlığı, zemin kotu, güneşte mi
  function koy(c0, c1, c2, t, rk, tur, gun) {
    if (nB >= MAKS) return;
    var o = nB++ * 20;
    B[o] = c0[0]; B[o + 1] = c1[0]; B[o + 2] = c2[0]; B[o + 3] = t[0];
    B[o + 4] = c0[1]; B[o + 5] = c1[1]; B[o + 6] = c2[1]; B[o + 7] = t[1];
    B[o + 8] = c0[2]; B[o + 9] = c1[2]; B[o + 10] = c2[2]; B[o + 11] = t[2];
    B[o + 12] = rk[0]; B[o + 13] = rk[1]; B[o + 14] = rk[2]; B[o + 15] = tur;
    B[o + 16] = EK[0]; B[o + 17] = EK[1]; B[o + 18] = gun === undefined ? EK[2] : gun; B[o + 19] = 0;
  }
  function cerceve(x, y, z, a) {                     // ileri u, sol v, yukarı w; taban zeminde
    var c = Math.cos(a), s = Math.sin(a);
    return { x: x, y: y, z: z, c: c, s: s, p: function (u, v, w) { return [x + c * u - s * v, y + s * u + c * v, z + w]; } };
  }
  function kutu(F, w, d, h, u, v, z0, rk, tur, gun) {  // çerçeveye hizalı w×d×h kutu, z0 taban
    koy([F.c * w, F.s * w, 0], [-F.s * d, F.c * d, 0], [0, 0, h], F.p(u, v, z0 + h / 2), rk, tur || 0, gun);
  }
  function cubuk(a, b, r, rk, gun) {                 // iki nokta arası kare kesitli çubuk (sokak.py cubuk ile aynı)
    var e = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], L = Math.hypot(e[0], e[1], e[2]) || 1e-6;
    var u = [e[1] / L, -e[0] / L, 0], ul = Math.hypot(u[0], u[1]);
    u = ul < 1e-6 ? [1, 0, 0] : [u[0] / ul, u[1] / ul, 0];
    var eh = [e[0] / L, e[1] / L, e[2] / L], w = [eh[1] * u[2] - eh[2] * u[1], eh[2] * u[0] - eh[0] * u[2], eh[0] * u[1] - eh[1] * u[0]];
    var wl = Math.hypot(w[0], w[1], w[2]) || 1;
    koy(e, [u[0] * 2 * r, u[1] * 2 * r, 0], [w[0] / wl * 2 * r, w[1] / wl * 2 * r, w[2] / wl * 2 * r],
      [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2], rk, 0, gun);
  }

  // --- modeller (sokak.py'deki insan, kopek, araba_parca ile aynı ölçüler) ---
  function insan(F, k, faz, g) {                     // g: [diz altı, gövde, baş] güneşte mi; sağ eli döndürür
    var s = k.boy / 1.75, sw = Math.sin(faz) * .2 * s, el;
    for (var yan = 1; yan >= -1; yan -= 2) {
      var d = yan * sw;
      cubuk(F.p(0, yan * .1 * s, .9 * s), F.p(d, yan * .1 * s, .05 + Math.max(0, d) * .12), .075 * s, renk(k.alt), g[0]);
      var e = F.p(-d * .8, yan * .27 * s, .86 * s);
      cubuk(F.p(0, yan * .24 * s, 1.42 * s), e, .05 * s, renk(k.ust), g[1]);
      if (yan < 0) el = e;
    }
    cubuk(F.p(0, 0, .88 * s), F.p(0, 0, 1.48 * s), .17 * s, renk(k.ust), g[1]);
    kutu(F, .19 * s, .19 * s, .22 * s, 0, 0, 1.49 * s, renk(k.ten), 0, g[2]);
    kutu(F, .21 * s, .21 * s, .1 * s, -.025 * s, 0, 1.64 * s, renk(k.sac), 0, g[2]);
    return el;
  }
  function kopek(F, k, faz, g) {
    var b = k.b, m = renk(k.tuy), sw = Math.sin(faz) * .07 * b;
    cubuk(F.p(-.3 * b, 0, .42 * b), F.p(.25 * b, 0, .45 * b), .12 * b, m, g);
    [[-.24, .07, 1], [-.24, -.07, -1], [.19, .07, -1], [.19, -.07, 1]].forEach(function (a) {
      cubuk(F.p(a[0] * b, a[1] * b, .4 * b), F.p(a[0] * b + a[2] * sw, a[1] * b, 0), .035 * b, m, g);
    });
    cubuk(F.p(.24 * b, 0, .45 * b), F.p(.36 * b, 0, .6 * b), .07 * b, m, g);
    kutu(F, .2 * b, .2 * b, .18 * b, .4 * b, 0, .55 * b, m, 0, g);
    cubuk(F.p(.46 * b, 0, .62 * b), F.p(.58 * b, 0, .58 * b), .045 * b, m, g);
    cubuk(F.p(-.3 * b, 0, .5 * b), F.p(-.44 * b, Math.sin(faz * 2) * .06 * b, .7 * b), .025 * b, m, g);
    return F.p(.34 * b, 0, .56 * b);
  }
  var TIP = {                                        // [uzunluk, en, gövde boyu, kabin uzunluğu, kabin boyu, kabin kayması, aks]
    sedan: [4.3, 1.8, .75, 2.3, .65, -.3, 1.4], taksi: [4.3, 1.8, .75, 2.3, .65, -.3, 1.4], minibus: [4.8, 1.9, 1.0, 3.5, .8, -.4, 1.65]
  };
  function araba(F, a, gece, g) {                    // g: [gövde, kabin] güneşte mi
    var t = TIP[a.tip], L = t[0], W = t[1], gh = t[2], kz = .35 + gh;
    kutu(F, L, W, gh, 0, 0, .35, renk(a.renk), 0, g[0]);
    kutu(F, t[3], W - .2, t[4], t[5], 0, kz, renk(a.renk), 0, g[1]);
    kutu(F, t[3] + .06, W - .16, t[4] * .62, t[5], 0, kz + t[4] * .15, renk(CAM), 0, g[1]);
    kutu(F, .7, W + .05, .7, -t[6], 0, 0, renk(TEKER), 0, g[0]); kutu(F, .7, W + .05, .7, t[6], 0, 0, renk(TEKER), 0, g[0]);
    if (a.tip === 'taksi') kutu(F, .55, .3, .2, t[5], 0, kz + t[4], gece ? [1.6, 1.3, .6] : renk('#efe9de'), gece ? 2 : 0, g[1]);
    if (!gece) return;
    for (var v = -1; v <= 1; v += 2) {
      kutu(F, .06, .3, .14, L / 2, v * (W / 2 - .28), .6, [2, 1.8, 1.4], 2);           // far
      kutu(F, .06, .28, .12, -L / 2, v * (W / 2 - .26), .65, [1, .04, .03], 2);       // stop
    }
  }
  function huzme(F, L) {                             // gece farın yolda öne doğru sönen ışığı
    var x = L / 2 + 5.2;
    koy([F.c * 10, F.s * 10, 0], [-F.s * 3.4, F.c * 3.4, 0], [0, 0, .01], F.p(x, 0, .03), [1, .86, .62], 3);
  }

  // --- rotalar ve şeritler ---
  function Rota(r) {
    this.ad = r.ad; this.n = r.nokta; this.kapi = r.kapi; this.yaya = r.yaya; this.golge = r.golge;
    var s = [0];
    for (var i = 1; i < this.n.length; i++) s.push(s[i - 1] + Math.hypot(this.n[i][0] - this.n[i - 1][0], this.n[i][1] - this.n[i - 1][1]));
    this.s = s; this.L = s[s.length - 1];
  }
  Rota.prototype.nokta = function (t) {
    t = Math.max(0, Math.min(this.L, t));
    var a = 0, b = this.s.length - 1;
    while (b - a > 1) { var m = (a + b) >> 1; if (this.s[m] <= t) a = m; else b = m; }
    var f = (t - this.s[a]) / ((this.s[b] - this.s[a]) || 1), p = this.n[a], q = this.n[b];
    return [p[0] + (q[0] - p[0]) * f, p[1] + (q[1] - p[1]) * f, p[2] + (q[2] - p[2]) * f];
  };
  Rota.prototype.yon = function (t) {
    var a = this.nokta(t - .5), b = this.nokta(t + .5);
    return Math.atan2(b[1] - a[1], b[0] - a[0]);
  };
  function bit(str, i, k) { var c = str.charCodeAt(Math.max(0, Math.min(str.length - 1, i))) - 48; return (c >> k) & 1 ? 0 : 1; }

  var V, ROTA, SERIT, yayalar = [], araclar = [], bekleyen = [], zaman = 0;

  function Yaya(rota, s) {
    this.rota = rota; this.s = s; this.v0 = rnd(1.1, 1.45) * (rota.kapi[0] || rota.kapi[1] ? .85 : 1); this.v = this.v0;
    this.faz = rnd(0, 6.3);
    this.k = { boy: rnd(1.62, 1.86), ust: sec(UST), alt: sec(ALT), ten: sec(TEN), sac: sec(SAC) };
    var duz = !rota.kapi[0] && !rota.kapi[1], z = Math.random();
    if (duz && z < .22) this.kopek = { b: rnd(.7, 1.1), tuy: sec(TUY) };
    else if (duz && z < .3) this.cocuk = { boy: rnd(1.05, 1.25), ust: sec(['#d0503c', '#c9a24a', '#4a5d7a', '#e8dfcc']), alt: sec(ALT), ten: this.k.ten, sac: sec(SAC) };
  }
  function Arac(serit, x) {
    this.serit = serit; this.x = x; this.v0 = rnd(8.5, 12.5); this.v = this.v0;
    this.tip = sec(['sedan', 'sedan', 'sedan', 'sedan', 'taksi', 'minibus']);
    this.renk = this.tip === 'taksi' ? '#d8b24a' : sec(BOYA);
  }

  // --- uçanlar (yalnız gündüz): mahallenin üstünde dönen güvercin sürüsü, arada geçen kargalar, çiçeklerde kelebekler ---
  // yörünge kameradan hesaplandı: büyük kısmı kadrajda, gökyüzünün ya da çatıların önünde (sokak.json'daki kamera)
  var SURU = { m: [20, 40, 25.8], r: [50, 22], w: .26, t0: rnd(0, 6.3) };
  var guvercinler = [], kargalar = [], kelebekler = [], kargaSonraki = rnd(3, 12);
  function plaka(a, u, v, k, rk) {                   // a kök, u kökten uca kanat, v kiriş, k kalınlık
    var n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], l = Math.hypot(n[0], n[1], n[2]) || 1;
    koy(u, v, [n[0] / l * k, n[1] / l * k, n[2] / l * k], [a[0] + u[0] / 2, a[1] + u[1] / 2, a[2] + u[2] / 2], rk, 0);
  }
  function kus(p, h, aci, boy, rk) {                 // p gövde ortası, h uçuş yönü, aci kanadın kalkışı (rad), boy kanat boyu
    var F = cerceve(p[0], p[1], p[2], h), c = Math.cos(aci) * boy, s = Math.sin(aci) * boy;
    kutu(F, boy * .7, boy * .22, boy * .2, 0, 0, -boy * .1, rk);
    for (var yan = 1; yan >= -1; yan -= 2) {
      plaka(F.p(.02 * boy, yan * .06 * boy, 0), [-F.s * yan * c, F.c * yan * c, s], [F.c * boy * .36, F.s * boy * .36, 0], .02, rk);
    }
  }
  function kanatAci(t, b, hz, suzul) {               // çırpış; suzul 0..1 arasında kanatlar V'de durur (süzülme)
    return .32 + (1 - suzul) * .62 * Math.sin(6.2832 * hz * t + b);
  }
  function suzulme(t, b) { var x = Math.sin(t * .55 + b); return x > .4 ? 1 : x < -.2 ? 0 : (x + .2) / .6; }
  function kelebek(p, aci, rk) {                     // iki kanat kameraya dönük düzlemde açılıp kapanır (sokak.py kanatli gibi)
    var m = V.kamera.matris;
    for (var yan = 1; yan >= -1; yan -= 2) plaka(p, [yan * .2 * m[0], yan * .2 * m[1], .2 * aci], [0, 0, .15], .01, rk);
  }
  function Kelebek(c) {
    this.c = c; this.f = [rnd(0, 6.3), rnd(0, 6.3), rnd(0, 6.3), rnd(0, 6.3)]; this.hz = rnd(6, 9);
    this.renk = sec(['#f4efe2', '#f4efe2', '#e7c14a', '#e08a3c']); this.kon = 0; this.konar = false; this.degis = rnd(2, 8); this.yer = c;
  }

  function kur(veri) {
    V = veri;
    ROTA = veri.rotalar.map(function (r) { return new Rota(r); });
    SERIT = veri.seritler.map(function (s) { return { y: s.y, yon: s.yon, x0: s.x0, golge: s.golge, sonraki: rnd(0, 4) }; });
    ROTA.forEach(function (r) {
      for (var i = 0; i < r.yaya; i++) {
        for (var dene = 0; dene < 20; dene++) {
          var s = rnd(0, r.L);
          if (yayalar.every(function (y) { return y.rota !== r || Math.abs(y.s - s) > 6; })) { yayalar.push(new Yaya(r, s)); break; }
        }
      }
    });
    SERIT.forEach(function (s) {
      for (var x = -125 + rnd(0, 30); x < 125; x += rnd(22, 75)) araclar.push(new Arac(s, x));
    });
    for (var i = 0; i < 9; i++) {
      guvercinler.push({ o: [rnd(-5, 5), rnd(-3.5, 3.5), rnd(-1.2, 1.2)], b: rnd(0, 6.3), b2: rnd(0, 6.3), hz: rnd(4, 5.5),
        renk: sec(['#4d5058', '#5a5e66', '#5a5e66', '#6e737c']) });
    }
    var c = (veri.cicekler || []).slice();          // önbellekte eski veri kalmışsa kelebeksiz sürer
    for (i = 0; i < 10 && c.length; i++) kelebekler.push(new Kelebek(c.splice(Math.floor(Math.random() * c.length), 1)[0]));
  }

  function guncelle(dt) {
    zaman += dt;
    // yayalar: önünde aynı yöne giden biri yakınsa yavaşla (köpeği de hesaba kat)
    var poz = yayalar.map(function (y) { var p = y.rota.nokta(y.s), a = y.rota.yon(y.s); return [p[0], p[1], Math.cos(a), Math.sin(a)]; });
    yayalar.forEach(function (y, i) {
      var hedef = y.v0, P = poz[i], on = 1.8 + (y.kopek ? 1.9 : 0);
      for (var j = 0; j < yayalar.length; j++) {
        if (j === i) continue;
        var Q = poz[j], dx = Q[0] - P[0], dy = Q[1] - P[1], ileri = dx * P[2] + dy * P[3], yan = Math.abs(dx * P[3] - dy * P[2]);
        if (ileri > 0 && ileri < on && yan < .5 && P[2] * Q[2] + P[3] * Q[3] > .3) hedef = Math.min(hedef, yayalar[j].v * ileri / on);
      }
      y.v += (hedef - y.v) * Math.min(1, dt * 3);
      y.s += y.v * dt;
      y.faz += y.v * dt / 1.4 * 6.2832;
    });
    yayalar = yayalar.filter(function (y) {
      if (y.s < y.rota.L) return true;
      bekleyen.push({ zaman: zaman + rnd(0, 7), rota: y.rota.kapi[1] || y.rota.kapi[0] ? sec(ROTA.filter(function (r) { return r.kapi[0] || r.kapi[1]; })) : y.rota });
      return false;
    });
    bekleyen = bekleyen.filter(function (b) {
      if (b.zaman > zaman) return true;
      var p = b.rota.nokta(0);
      if (yayalar.some(function (y) { var q = y.rota.nokta(y.s); return Math.hypot(q[0] - p[0], q[1] - p[1]) < 4; })) { b.zaman = zaman + 1; return true; }
      yayalar.push(new Yaya(b.rota, 0));
      return false;
    });
    // arabalar: şeritte öndekine yaklaşınca yavaşla; şeridin başından aralıklarla yenisi girer
    SERIT.forEach(function (s) {
      var sira = araclar.filter(function (a) { return a.serit === s; }).sort(function (a, b) { return (b.x - a.x) * s.yon; });
      sira.forEach(function (a, i) {
        var hedef = a.v0;
        if (i > 0) hedef = Math.min(hedef, Math.max(0, ((sira[i - 1].x - a.x) * s.yon - 5 - 2.5) / 1.2));
        a.v += Math.max(-6 * dt, Math.min(2.5 * dt, hedef - a.v));
        a.x += a.v * s.yon * dt;
      });
      var bas = -130 * s.yon, son = sira[sira.length - 1];
      if (zaman > s.sonraki && (!son || (son.x - bas) * s.yon > 16)) {
        var yeni = new Arac(s, bas); if (son) yeni.v = Math.min(yeni.v0, son.v + 2);
        araclar.push(yeni); s.sonraki = zaman + Math.max(2, -Math.log(Math.random()) * 7);
      }
    });
    araclar = araclar.filter(function (a) { return a.x * a.serit.yon < 132; });
    // kargalar: arada bir iki üç tanesi mahallenin üstünden bir uçtan öbür uca geçer
    if (zaman > kargaSonraki) {
      var yon = Math.random() < .5 ? 1 : -1, y0 = rnd(85, 100), z0 = rnd(29, 31), v = rnd(9.5, 11), n = 2 + (Math.random() < .5);
      for (var i = 0; i < n; i++) {
        kargalar.push({ x: (yon > 0 ? -110 : 200) - yon * i * rnd(2.5, 4.5), y: y0 + rnd(-2, 2), z: z0 + rnd(-.6, .6), v: v, yon: yon, b: rnd(0, 6.3), b2: rnd(0, 6.3) });
      }
      kargaSonraki = zaman + rnd(18, 40);
    }
    kargalar.forEach(function (k) { k.x += k.v * k.yon * dt; });
    kargalar = kargalar.filter(function (k) { return k.yon > 0 ? k.x < 210 : k.x > -120; });
    // kelebekler: çiçeğin üstünde dolanır, arada konup kanatlarını yavaşça açıp kapar
    kelebekler.forEach(function (k) {
      if (zaman > k.degis) {
        k.konar = !k.konar; k.degis = zaman + (k.konar ? rnd(2, 6) : rnd(4, 10));
        if (k.konar) k.yer = [k.c[0] + rnd(-.3, .3), k.c[1] + rnd(-.2, .2), k.c[2] + .38];
      }
      k.kon = Math.max(0, Math.min(1, k.kon + (k.konar ? dt : -dt)));
    });
  }

  function ciz(gece) {
    nB = 0;
    var golgeli = [];                                // gölgesini çizecek nesnelerin örnek aralıkları
    yayalar.forEach(function (y) {
      var r = y.rota, p = r.nokta(y.s), a = r.yon(y.s), F = cerceve(p[0], p[1], p[2], a), i = Math.floor(y.s / .5);
      var alfa = Math.min(1, r.kapi[0] ? y.s / 1.5 : 1, r.kapi[1] ? (r.L - y.s) / 1.5 : 1);
      var g = [bit(r.golge, i, 0), bit(r.golge, i, 1), bit(r.golge, i, 2)], ilk = nB;
      EK = [Math.max(0, alfa), p[2], 1];
      var el = insan(F, y.k, y.faz, g);
      if (y.kopek) {
        var q = r.nokta(y.s + 1.4), K = cerceve(q[0] + .45 * F.s, q[1] - .45 * F.c, q[2], a);
        cubuk(el, kopek(K, y.kopek, y.faz * 1.6, g[0]), .012, renk('#2b2b2b'), g[0]);
      }
      if (y.cocuk) insan(cerceve(p[0] + .55 * F.s, p[1] - .55 * F.c, p[2], a), y.cocuk, y.faz * 1.35, g);
      if (g[0] && alfa > .99) golgeli.push([ilk, nB]);
    });
    var hz = [];
    araclar.forEach(function (a) {
      var s = a.serit, F = cerceve(a.x, s.y, 0, s.yon > 0 ? 0 : Math.PI), i = Math.round((a.x - s.x0) / .5);
      var g = [bit(s.golge, i, 0), bit(s.golge, i, 1)], ilk = nB;
      EK = [1, 0, 1];
      araba(F, a, gece, g);
      if (g[0]) golgeli.push([ilk, nB]);
      if (gece) hz.push([F, TIP[a.tip][0]]);
    });
    if (!gece) {
      EK = [1, 0, 1];
      var t = zaman, q = SURU.w * t + SURU.t0, cq = Math.cos(q), sq = Math.sin(q);
      var h = Math.atan2(SURU.r[1] * cq, -SURU.r[0] * sq), ch = Math.cos(h), sh = Math.sin(h);
      var m = [SURU.m[0] + SURU.r[0] * cq, SURU.m[1] + SURU.r[1] * sq, SURU.m[2] + 2.5 * Math.sin(2 * q)];
      guvercinler.forEach(function (g) {
        var u = g.o[0] + .8 * Math.sin(t * .5 + g.b), v = g.o[1] + .6 * Math.sin(t * .4 + g.b2);
        kus([m[0] + ch * u - sh * v, m[1] + sh * u + ch * v, m[2] + g.o[2] + .3 * Math.sin(t * 1.3 + g.b)], h,
          kanatAci(t, g.b, g.hz, suzulme(t, g.b2)), .55, renk(g.renk));   // gerçekten iri: uzakta seçilsin
      });
      kargalar.forEach(function (k) {
        kus([k.x, k.y, k.z + .4 * Math.sin(t * .9 + k.b)], k.yon > 0 ? 0 : Math.PI, kanatAci(t, k.b, 3, suzulme(t * .8, k.b2)), .62, renk('#2a2b2e'));
      });
      kelebekler.forEach(function (k) {
        var f = k.f, e = k.kon * k.kon * (3 - 2 * k.kon);
        var p = [k.c[0] + .7 * Math.sin(t * .9 + f[0]) + .3 * Math.sin(t * 2.3 + f[3]), k.c[1] + .4 * Math.sin(t * 1.1 + f[1]),
          k.c[2] + .55 + .35 * (.5 + .5 * Math.sin(t * 1.7 + f[2])) + .05 * Math.sin(6.2832 * k.hz * t)];
        for (var i = 0; i < 3; i++) p[i] += (k.yer[i] - p[i]) * e;
        kelebek(p, (.5 + .8 * Math.sin(6.2832 * k.hz * t + f[0])) * (1 - e) + (2 + .6 * Math.sin(t * 2.5 + f[1])) * e, renk(k.renk));
      });
    }
    var nO = nB;
    EK = [.34, 0, 1];
    hz.forEach(function (h) { huzme(h[0], h[1]); });
    return { opak: nO, huzme: nB - nO, golgeli: golgeli };
  }

  // --- WebGL ---
  var gl, tuval, pD, pM, vaoD, vaoM, tampon, derinlik, U = {}, PV, KAM;
  var VS_D = '#version 300 es\nin vec2 p;void main(){gl_Position=vec4(p,0.,1.);}';
  var FS_D = '#version 300 es\nprecision highp float;uniform highp sampler2D der;uniform vec2 boy;uniform vec3 nfo;out vec4 o;\n' +
    'void main(){ivec2 ts=textureSize(der,0);ivec2 t=clamp(ivec2(gl_FragCoord.xy/boy*vec2(ts)),ivec2(0),ts-1);vec4 c=texelFetch(der,t,0);\n' +
    'float d=(c.r+c.g/255.)*nfo.z,n=nfo.x,f=nfo.y;float z=(f+n)/(f-n)-2.*f*n/((f-n)*d);gl_FragDepth=clamp(z*.5+.5,0.,1.);o=vec4(0.);}';
  var VS_M = '#version 300 es\nin vec3 p;in vec4 mx,my,mz,rk,ek;uniform mat4 pv;uniform vec3 gunes;uniform float golge;\n' +
    'out vec3 w;out vec4 r;out vec3 e;out vec3 yp;\n' +
    'void main(){vec4 q=vec4(p,1.);vec3 a=vec3(dot(mx,q),dot(my,q),dot(mz,q));\n' +
    'if(golge>.5){a-=gunes*((a.z-ek.y)/gunes.z);a.z=ek.y+.05;}w=a;r=rk;e=ek.xyz;yp=p;gl_Position=pv*vec4(a,1.);}';
  var FS_M = '#version 300 es\nprecision highp float;in vec3 w;in vec4 r;in vec3 e;in vec3 yp;\n' +
    'uniform vec3 kam,gunes,a0,a1,gs,sis,lr;uniform float golge,golgeA;uniform vec3 lamba[24];uniform int nl;out vec4 o;\n' +
    'vec3 srgb(vec3 c){c=clamp(c,0.,1.);return mix(c*12.92,1.055*pow(c,vec3(1./2.4))-.055,step(.0031308,c));}\n' +
    'void main(){if(golge>.5){o=vec4(0.,0.,0.,golgeA);return;}float a=e.x;\n' +
    'if(r.a>2.5){float t=yp.x+.5,s=yp.y*2.;float g=(1.-t)*(1.-t)*(1.-s*s)*a;o=vec4(r.rgb*g,g);return;}\n' +
    'if(r.a>1.5){o=vec4(srgb(r.rgb)*a,a);return;}\n' +
    'vec3 n=cross(dFdx(w),dFdy(w));float l=length(n);n=l>1e-12?n/l:vec3(0.,0.,1.);if(dot(n,kam-w)<0.)n=-n;\n' +  // ince kanatta sıfır olabilir
    'vec3 al=mix(r.rgb,sis,clamp((w.y-8.)/120.,0.,.45));vec3 k=a0+a1*n.z+gs*max(0.,dot(n,gunes))*e.z;\n' +
    'for(int i=0;i<24;i++){if(i>=nl)break;vec3 d=lamba[i]-w;float d2=max(dot(d,d),20.);k+=lr*smoothstep(-.1,.2,dot(n,d)*inversesqrt(d2))/d2;}\n' +
    'o=vec4(srgb(al*k)*a,a);}';

  function program(vs, fs, adlar) {
    var p = gl.createProgram();
    [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]].forEach(function (x) {
      var s = gl.createShader(x[0]); gl.shaderSource(s, x[1]); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
      gl.attachShader(p, s);
    });
    adlar.forEach(function (a, i) { gl.bindAttribLocation(p, i, a); });
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    return p;
  }
  function matrisler() {
    var m = V.kamera.matris, t = [m[12], m[13], m[14]], n = 20, f = 2000, tx = V.kamera.tanx, en = V.kamera.boy[0] / V.kamera.boy[1];
    var G = new Float32Array(16), P = new Float32Array(16);
    for (var i = 0; i < 3; i++) {
      for (var j = 0; j < 3; j++) G[j * 4 + i] = m[i * 4 + j];
      G[12 + i] = -(m[i * 4] * t[0] + m[i * 4 + 1] * t[1] + m[i * 4 + 2] * t[2]);
    }
    G[15] = 1;
    P[0] = 1 / tx; P[5] = en / tx; P[10] = (f + n) / (n - f); P[11] = -1; P[14] = 2 * f * n / (n - f);
    PV = new Float32Array(16);
    for (var c = 0; c < 4; c++) for (var r = 0; r < 4; r++) {
      var s = 0; for (var k = 0; k < 4; k++) s += P[k * 4 + r] * G[c * 4 + k]; PV[c * 4 + r] = s;
    }
    KAM = t;
  }

  function glKur(resim) {
    tuval = document.createElement('canvas');
    tuval.className = 'manzara manzara--canli';
    tuval.setAttribute('aria-hidden', 'true');
    gl = tuval.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: true, stencil: true, powerPreference: 'low-power' });
    if (!gl) return false;
    pD = program(VS_D, FS_D, ['p']);
    pM = program(VS_M, FS_M, ['p', 'mx', 'my', 'mz', 'rk', 'ek']);
    ['kam', 'gunes', 'a0', 'a1', 'gs', 'sis', 'lr', 'golge', 'golgeA', 'lamba', 'nl', 'pv'].forEach(function (a) { U[a] = gl.getUniformLocation(pM, a); });
    vaoD = gl.createVertexArray(); gl.bindVertexArray(vaoD);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    vaoM = gl.createVertexArray(); gl.bindVertexArray(vaoM);
    var k = [];
    [[0, 1, 2], [1, 2, 0], [2, 0, 1]].forEach(function (ek) {          // altı yüz, her biri iki üçgen
      [-.5, .5].forEach(function (d) {
        [[-.5, -.5], [.5, -.5], [-.5, .5], [-.5, .5], [.5, -.5], [.5, .5]].forEach(function (q) {
          var v = [0, 0, 0]; v[ek[0]] = d; v[ek[1]] = q[0]; v[ek[2]] = q[1]; k.push(v[0], v[1], v[2]);
        });
      });
    });
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(k), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
    tampon = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, tampon);
    gl.bufferData(gl.ARRAY_BUFFER, B.byteLength, gl.DYNAMIC_DRAW);
    for (var i = 0; i < 5; i++) {
      gl.enableVertexAttribArray(1 + i); gl.vertexAttribPointer(1 + i, 4, gl.FLOAT, false, 80, i * 16); gl.vertexAttribDivisor(1 + i, 1);
    }
    gl.bindVertexArray(null);
    derinlik = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, derinlik);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, resim);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    matrisler();
    kap.appendChild(tuval);
    boyutla();
    return true;
  }

  function boyutla() {                               // çizim tamponu görünen boyuta (object-fit: cover) göre; en fazla 2400
    var en = V.kamera.boy[0], boy = V.kamera.boy[1], r = kap.getBoundingClientRect();
    var g = Math.max(r.width, r.height * en / boy) * Math.min(2, window.devicePixelRatio || 1);
    var w = Math.round(Math.max(800, Math.min(en, g))), h = Math.round(w * boy / en);
    if (tuval.width !== w) { tuval.width = w; tuval.height = h; }
  }

  function kare() {
    var gece = kok.getAttribute('data-tema') === 'gece', L = gece ? ISIK.gece : ISIK.gunduz, d = ciz(gece);
    gl.viewport(0, 0, tuval.width, tuval.height);
    gl.clearColor(0, 0, 0, 0); gl.clearDepth(1); gl.clearStencil(0);
    gl.depthMask(true); gl.colorMask(true, true, true, true);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT | gl.STENCIL_BUFFER_BIT);
    // 1) sabit sahnenin derinliği
    gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.ALWAYS); gl.colorMask(false, false, false, false); gl.disable(gl.BLEND);
    gl.useProgram(pD); gl.bindVertexArray(vaoD);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, derinlik);
    gl.uniform1i(gl.getUniformLocation(pD, 'der'), 0);
    gl.uniform2f(gl.getUniformLocation(pD, 'boy'), tuval.width, tuval.height);
    gl.uniform3f(gl.getUniformLocation(pD, 'nfo'), 20, 2000, V.derinlik.olcek);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    // 2) canlılar
    gl.colorMask(true, true, true, true); gl.depthFunc(gl.LESS);
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.useProgram(pM); gl.bindVertexArray(vaoM);
    gl.bindBuffer(gl.ARRAY_BUFFER, tampon); gl.bufferSubData(gl.ARRAY_BUFFER, 0, B, 0, nB * 20);
    gl.uniformMatrix4fv(U.pv, false, PV); gl.uniform3fv(U.kam, KAM); gl.uniform3fv(U.gunes, V.gunes);
    gl.uniform3fv(U.a0, L.a0); gl.uniform3fv(U.a1, L.a1); gl.uniform3fv(U.gs, L.gs); gl.uniform3fv(U.sis, L.sis);
    var lr = renk('#ffcf8f').map(function (c) { return c * L.lamba; });
    gl.uniform3fv(U.lr, lr); gl.uniform1i(U.nl, L.lamba ? Math.min(24, V.lambalar.length) : 0);
    gl.uniform3fv(U.lamba, new Float32Array([].concat.apply([], V.lambalar.slice(0, 24))));
    gl.uniform1f(U.golge, 0); gl.uniform1f(U.golgeA, GOLGE_A);
    gl.drawArraysInstanced(gl.TRIANGLES, 0, 36, d.opak);
    gl.depthMask(false);
    if (d.huzme) {
      // 3) gece: farların yoldaki ışığı (öndeki sabit şeylerin arkasında kalır)
      gl.vertexAttribDivisor(1, 1);
      for (var i = 0; i < 5; i++) gl.vertexAttribPointer(1 + i, 4, gl.FLOAT, false, 80, d.opak * 80 + i * 16);
      gl.drawArraysInstanced(gl.TRIANGLES, 0, 36, d.huzme);
      for (i = 0; i < 5; i++) gl.vertexAttribPointer(1 + i, 4, gl.FLOAT, false, 80, i * 16);
    }
    if (!gece && d.golgeli.length) {
      // 4) gündüz: güneş gölgeleri zemine yatırılır; her piksel bir kez kararır
      gl.enable(gl.STENCIL_TEST); gl.stencilFunc(gl.EQUAL, 0, 255); gl.stencilOp(gl.KEEP, gl.KEEP, gl.INCR);
      gl.uniform1f(U.golge, 1);
      d.golgeli.forEach(function (a) {
        for (var i = 0; i < 5; i++) gl.vertexAttribPointer(1 + i, 4, gl.FLOAT, false, 80, a[0] * 80 + i * 16);
        gl.drawArraysInstanced(gl.TRIANGLES, 0, 36, a[1] - a[0]);
      });
      for (var j = 0; j < 5; j++) gl.vertexAttribPointer(1 + j, 4, gl.FLOAT, false, 80, j * 16);
      gl.disable(gl.STENCIL_TEST);
    }
    gl.bindVertexArray(null);
  }

  var gorunur = false, son = 0, istek = 0;
  function dongu(t) {
    istek = 0;
    if (!gorunur) return;
    var dt = son ? Math.min(.1, (t - son) / 1000) : 0; son = t;
    guncelle(dt); kare();
    istek = requestAnimationFrame(dongu);
  }
  function basla() { if (!istek && !azalt) { son = 0; istek = requestAnimationFrame(dongu); } }

  function yukle() {
    var resim = new Image();
    Promise.all([
      fetch('img/manzara-sokak.json').then(function (r) { return r.json(); }),
      new Promise(function (ok, hata) { resim.onload = ok; resim.onerror = hata; resim.src = 'img/manzara-derinlik.webp'; })
    ]).then(function (s) {
      kur(s[0]);
      if (!glKur(resim)) return;
      guncelle(0); kare();
      requestAnimationFrame(function () { tuval.classList.add('hazir'); });
      new MutationObserver(function () { if (azalt || !gorunur) kare(); }).observe(kok, { attributes: true, attributeFilter: ['data-tema'] });
      window.addEventListener('resize', function () { boyutla(); kare(); });
      new IntersectionObserver(function (g) { gorunur = g[0].isIntersecting; if (gorunur) basla(); }).observe(kap);
    }).catch(function (h) {                         // olmazsa yalnız görsel kalır
      if (tuval && tuval.parentNode) tuval.parentNode.removeChild(tuval);
      console.warn('sokak:', h);
    });
  }
  var bekci = new IntersectionObserver(function (g) {
    if (!g[0].isIntersecting) return;
    bekci.disconnect(); yukle();
  }, { rootMargin: '600px 0px' });
  bekci.observe(kap);
})();
