/* Ankara'nın o saatteki havası (MET Norway, CC BY 4.0). Footer sokağı (sokak.js) ve süreç maketi (sahne.min.js) ortak
   kullanır; veri bir kez çekilir. Sonuç window.havaDurumu = { sembol, hiz, yon, gercek, sicaklik } (sembol MET'in symbol_code'u,
   rüzgâr m/s ve geldiği yön derece, sıcaklık °C; zorlanınca da gerçek veriden) ve her değerlendirmede document'a 'hava' olayı (detail aynı nesne).
   ?hava=heavysnow gibi MET sembol koduyla (isteğe bağlı &ruzgar=hız,yön) zorlanır; o zaman gercek false.
   MET: ticari kullanım serbest, tarayıcıdan özel başlıksız düz GET, en çok 4 ondalık; yanıt 3 saat localStorage'da
   saklanır (Ankara tahmini 6 saatte bir yenilenir), saatlik dizi o saatin sembolünü verir. Dakikada bir yeniden bakılır. */
(function () {
  'use strict';
  var URL_ = 'https://api.met.no/weatherapi/locationforecast/2.0/compact?lat=39.9334&lon=32.8597', SAKLA = 108e5;
  var istek = -6e4, kayit = null;
  function yay(sembol, hiz, yon, gercek, sicaklik) {
    var d = { sembol: sembol || '', hiz: +hiz || 0, yon: +yon || 0, gercek: gercek, sicaklik: typeof sicaklik === 'number' ? sicaklik : null };
    window.havaDurumu = d;
    document.dispatchEvent(new CustomEvent('hava', { detail: d }));
  }
  function saatlik(s) {                              // [zaman, sembol, rüzgâr hızı, yönü, sıcaklık] dizisinden şu anki saat
    var simdi = Date.now();
    return Array.isArray(s) ? s.filter(function (x) { return Array.isArray(x) && x[0] <= simdi && simdi < x[0] + 36e5; })[0] : null;
  }
  function taze(k) { var y = Date.now() - k.t; return y >= 0 && y < SAKLA; }   // gelecek tarihli ya da bozuk zaman: eski
  function kaydet(k) { kayit = k; try { localStorage.setItem('ao-hava', JSON.stringify(k)); } catch (h) {} }
  function sec() {
    var o = /[?&]hava=([a-z]+)/.exec(location.search), r = /[?&]ruzgar=([\d.]+),([\d.]+)/.exec(location.search) || [];
    try {                                           // depodaki kayıt (öbür sekme yazmış olabilir) yalnız bellektekinden yeniyse
      var d = JSON.parse(localStorage.getItem('ao-hava'));
      if (d && typeof d.t === 'number' && d.t <= Date.now() && Array.isArray(d.s) && (!kayit || d.t > kayit.t)) kayit = d;
    } catch (h) {}
    var k = kayit, s = k && saatlik(k.s);
    if (o) yay(o[1], r[1], r[2], false, s && s[4]);                     // zorlanan havada sıcaklık yine gerçek veriden
    else yay(s ? String(s[1]) : '', s && s[2], s && s[3], true, s && s[4]);   // eskimiş kayıt da bu saati kapsıyorsa onunla sürer
    if ((k && taze(k) && (!k.s.length || k.s[0].length > 4)) || Date.now() - istek < 6e4) return;   // kayıt 3 saat taze; istek 30 sn'de düşer, dakikada en çok bir
    istek = Date.now();
    fetch(URL_, window.AbortSignal && AbortSignal.timeout ? { signal: AbortSignal.timeout(3e4) } : {}).then(function (y) { if (!y.ok) throw new Error('MET ' + y.status); return y.json(); }).then(function (d) {
      var s = d.properties.timeseries.slice(0, 14).map(function (x) {
        var n = x.data.next_1_hours, i = x.data.instant.details;
        return [Date.parse(x.time), n ? n.summary.symbol_code : '', i.wind_speed, i.wind_from_direction, i.air_temperature];
      });
      kaydet({ t: Date.now(), s: s });
      sec();
    }).catch(function (h) {                         // olmadıysa eldeki diziyle sürer, 30 dakika sonra yeniden denenir
      console.warn('hava:', h);
      kaydet({ t: Date.now() - SAKLA + 18e5, s: kayit && kayit.s || [] });
    });
  }
  sec(); setInterval(sec, 6e4);
})();
