---
title: Dışa aktarma
description: Hidrant planını PNG veya PDF, nesneleri GPX veya CSV olarak dışa aktarın.
eyebrow: Dışa aktarma
lead: Harita görünümünü yazdırılabilir plana veya navigasyon ve tablolar için nokta listesine dönüştürün.
order: 5
---

## Hangi biçim ne için? {#formate}

| Biçim | Sonuç |
|---|---|
| **PNG** | başlık, ölçek, tarih ve atıf içeren görüntü |
| **PDF** | yazdırmaya hazır aynı plan |
| **GPX** | rota noktaları olarak nesneler |
| **CSV** | her nesnenin ayrıntılarını içeren tablo |

Dışa aktarma yalnızca bilgisayarda kullanılabilir. Izgara ve sokak indeksi içeren plan için [şehir planını](../town-plan/) kullanın.

## Adım adım {#ablauf}

:::figure export frame=plain spots=format,select,view,png,gpx
Dışa aktarma menüsü.
:::

:::steps
1. Aşağı ok düğmesiyle dışa aktarma menüsünü açın.
2. Serbest biçimi veya yatay/dikey A4’ü seçin.
3. Haritada bir dikdörtgen çizin ya da **Use visible area** seçin.
4. PNG, PDF, GPX veya CSV biçimini seçin. PNG/PDF seçildiğinde aşağıdaki ayarlarla **Harita oluştur** penceresi açılır.
5. 15–18 arasında ayrıntı düzeyini seçin.
6. PNG/PDF için altlık haritayı **RENKLİ** veya **S/B** seçin (bkz. [aşağıda](#farbe)).
7. PNG/PDF için **PLAN** veya **YALNIZCA HARİTA** seçin (bkz. [aşağıda](#nur-karte)).
8. Başlığı kontrol edip **Create**’e basın.
:::

İlerleme penceresi işlemi gösterir; **Cancel Process** durdurur.

## Planın içeriği {#plan}

PNG ve PDF harita alanını, başlığı, ölçeği, tarihi ve OpenStreetMap atfını içerir.

## Renkli veya siyah-beyaz {#farbe}

**Altlık harita** altında **RENKLİ** haritayı normal renkleriyle çizer. **S/B** altlık haritayı yüksek kontrastlı koyu gri tonlarla çizer; lazer yazıcılar ve fotokopi makineleri için uygundur. İtfaiye sembolleri ve belediye sınırları renkli kalır. Hava fotoğrafları yalnızca gri tonlamaya çevrilir. Ayar kaydedilmez.

## Yalnızca harita {#nur-karte}

**YALNIZCA HARİTA** ile çerçeve, başlık ve alt bilgi olmadan yalnızca harita alanını alırsınız, örneğin kendi belgeleriniz için. Ölçek sol alttadır. Kaynak bilgisi (OpenStreetMap ve arka plan haritası) sağ altta küçük yazılır ve görünür kalmalıdır. PDF’te A4 biçimleri sayfanın tamamını doldurur; **Serbest** seçildiğinde sayfa görüntü boyutundadır.

## GPX ve CSV {#gpx-csv}

**GPX**, nesneleri ad ve ayrıntılarla rota noktaları olarak içerir. **CSV**, tür, referans, koordinatlar ve kayıtlı diğer bilgileri içeren tablodur.

:::figure title frame=plain
Önerilen başlık plan oluşturulmadan önce değiştirilebilir.
:::

## Sınırlar {#grenzen}

En büyük alan 10 × 10 km’dir. Büyük alanlarda ayrıntıyı azaltın veya daha küçük alan seçin. “© OpenStreetMap contributors” atfını koruyun.
