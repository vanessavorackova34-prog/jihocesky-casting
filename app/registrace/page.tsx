"use client";

import { useState } from "react";
import Link from "next/link";
import { regions, getCitiesForRegion } from "../../lib/locations";
import { europeanCountries } from "../../lib/countries";

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const SUPABASE_KEY = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!;

const MAX_PHOTOS = 10;
const MAX_FILE_SIZE = 15 * 1024 * 1024;

function safeFileName(name: string) {
  return name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9._-]/g, "-")
    .replace(/-+/g, "-");
}

const MAX_IMAGE_EDGE = 1800;
const JPEG_QUALITY = 0.82;

async function optimizePhoto(file: File, index: number) {
  // SVG/GIF necháváme beze změny. U ostatních fotek se pokusíme
  // o převod do úsporného JPEG, aby se databáze načítala rychle.
  if (
    file.type === "image/svg+xml" ||
    file.type === "image/gif"
  ) {
    return file;
  }

  const objectUrl = URL.createObjectURL(file);

  try {
    const image = new Image();
    image.decoding = "async";

    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () => reject(
        new Error("Fotografii se nepodařilo načíst.")
      );
      image.src = objectUrl;
    });

    const sourceWidth = image.naturalWidth;
    const sourceHeight = image.naturalHeight;

    if (!sourceWidth || !sourceHeight) {
      return file;
    }

    const scale = Math.min(
      1,
      MAX_IMAGE_EDGE / Math.max(sourceWidth, sourceHeight)
    );

    const width = Math.max(
      1,
      Math.round(sourceWidth * scale)
    );
    const height = Math.max(
      1,
      Math.round(sourceHeight * scale)
    );

    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;

    const context = canvas.getContext("2d", {
      alpha: false,
    });

    if (!context) return file;

    context.drawImage(image, 0, 0, width, height);

    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(
        resolve,
        "image/jpeg",
        JPEG_QUALITY
      )
    );

    if (!blob) return file;

    // Pokud by převod výjimečně vytvořil větší soubor, ponecháme originál.
    if (
      blob.size >= file.size &&
      file.type !== "image/heic" &&
      file.type !== "image/heif"
    ) {
      return file;
    }

    const base =
      safeFileName(
        file.name.replace(/\.[^.]+$/, "")
      ) || `foto-${index + 1}`;

    return new File(
      [blob],
      `${base}.jpg`,
      {
        type: "image/jpeg",
        lastModified: Date.now(),
      }
    );
  } catch {
    return file;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export default function Registration() {
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");
  const [sending, setSending] = useState(false);
  const [myLink, setMyLink] = useState("");
  const [copied, setCopied] = useState(false);
  const [role, setRole] = useState("");
  const [acting, setActing] = useState<string[]>([]);

  const [selectedCountry, setSelectedCountry] = useState("Česká republika");
  const [selectedRegion, setSelectedRegion] = useState("");
  const [selectedCity, setSelectedCity] = useState("");

  const cities = getCitiesForRegion(selectedRegion);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();

    setMsg("");
    setErr("");
    setMyLink("");
    setCopied(false);

    const form = e.currentTarget;
    const f = new FormData(form);
    const showreel = String(f.get("showreel_url") || "").trim();
    if (["Herec / herečka","Profesionální herec / herečka"].includes(String(f.get("role"))) && !showreel) { setErr("Vložte odkaz na herecký showreel."); return; }
    if (showreel && !/^https:\/\//i.test(showreel)) { setErr("Vložte platný HTTPS odkaz na video."); return; }
    const actingDetails: string[] = [];
    if (["Herec / herečka", "Profesionální herec / herečka", "FE", "EPI"].includes(String(f.get("role")))) {
      const groups = [{"key":"school","label":"Herecká škola / konzervatoř","fields":[{"name":"school_name","label":"Název školy"},{"name":"school_subject","label":"Studovaný obor"}]},{"key":"theatre","label":"Divadelní zkušenosti","fields":[{"name":"theatre_name","label":"Název divadla"},{"name":"theatre_roles","label":"Odehrané role"}]},{"key":"film","label":"Film, seriály, reklamy, FE nebo EPI role","fields":[{"name":"film_roles","label":"Název projektu a role"}]}];
      if (!acting.length) { setErr("Vyberte alespoň jednu hereckou zkušenost, nebo zvolte Komparz."); return; }
      for (const group of groups.filter(g => acting.includes(g.key))) {
        const values = group.fields.map(field => String(f.get(field.name) || "").trim());
        if (values.some(v => !v)) { setErr("Vyplňte všechny vybrané herecké údaje."); return; }
        actingDetails.push(group.label + ": " + group.fields.map((field,i) => field.label + ": " + values[i]).join("; "));
      }
    }

    const photos = f.getAll("photos").filter(
      (item): item is File =>
        item instanceof File && item.size > 0
    );

    if (photos.length < 1 || photos.length > MAX_PHOTOS) {
      setErr(
        "Nahraj prosím alespoň jednu a maximálně deset fotografií."
      );
      return;
    }

    const invalid = photos.find(
      (file) =>
        !file.type.startsWith("image/") ||
        file.size > MAX_FILE_SIZE
    );

    if (invalid) {
      setErr(
        "Fotografie musí být obrázky a každá může mít maximálně 15 MB."
      );
      return;
    }

    if ((selectedCountry === "Česká republika" || selectedCountry === "Slovensko") && !selectedRegion) {
      setErr("Vyber prosím kraj.");
      return;
    }

    if (!selectedCity.trim()) {
      setErr("Vyber prosím město.");
      return;
    }

    setSending(true);

    try {
      const candidateId = crypto.randomUUID();
      const editToken = crypto.randomUUID();

      const payload = {
        id: candidateId,
        edit_token: editToken,
        first_name: f.get("first_name"),
        last_name: f.get("last_name"),
        age: Number(f.get("age")),
        gender: f.get("gender"),
        country: selectedCountry,
        kraj: (selectedCountry === "Česká republika" || selectedCountry === "Slovensko") ? f.get("kraj") : null,
        city: f.get("city"),
        phone: f.get("phone"),
        email: f.get("email"),
        role: f.get("role"),
        height_cm: f.get("height_cm") ? Number(f.get("height_cm")) : null,
        chest_cm: f.get("chest_cm") ? Number(f.get("chest_cm")) : null,
        waist_cm: f.get("waist_cm") ? Number(f.get("waist_cm")) : null,
        hips_cm: f.get("hips_cm") ? Number(f.get("hips_cm")) : null,
        inseam_cm: f.get("inseam_cm") ? Number(f.get("inseam_cm")) : null,
        shoe_size: f.get("shoe_size") ? Number(f.get("shoe_size")) : null,
        has_driving_license: f.get("has_driving_license") === "yes",
        has_own_car: f.get("has_own_car") === "yes",
        hair_color: f.get("hair_color") || null,
        eye_color: f.get("eye_color") || null,
        clothing_size: f.get("clothing_size") || null,
        trouser_size: f.get("trouser_size") || null,
        head_cm: f.get("head_cm") ? Number(f.get("head_cm")) : null,
        languages: f.get("languages") || null,
        skills: f.get("skills") || null,
        experience: [...actingDetails, String(f.get("experience") || "").trim()].filter(Boolean).join("\n"),
        availability: f.get("availability"),
        professional_photoshoot_interest:
          f.get("professional_photoshoot_interest") === "yes"
            ? true
            : f.get("professional_photoshoot_interest") === "no"
              ? false
              : null,
        showreel_url: showreel || null,
        photo_paths: [],
      };

      const response = await fetch(
        `${SUPABASE_URL}/rest/v1/candidates`,
        {
          method: "POST",
          headers: {
            apikey: SUPABASE_KEY,
            Authorization: `Bearer ${SUPABASE_KEY}`,
            "Content-Type": "application/json",
            Prefer: "return=minimal",
          },
          body: JSON.stringify(payload),
        }
      );

      if (!response.ok) {
        throw new Error(await response.text());
      }

      const uploadedPaths: string[] = [];

      for (let i = 0; i < photos.length; i++) {
        const file = await optimizePhoto(
          photos[i],
          i
        );

        const ext = file.name.includes(".")
          ? file.name.split(".").pop()
          : "jpg";

        const base =
          safeFileName(
            file.name.replace(/\.[^.]+$/, "")
          ) || `foto-${i + 1}`;

        const path =
          `${candidateId}/${Date.now()}-${i + 1}-${base}.${ext}`;

        const uploadResponse = await fetch(
          `${SUPABASE_URL}/storage/v1/object/fotky-hercu/${path}`,
          {
            method: "POST",
            headers: {
              apikey: SUPABASE_KEY,
              Authorization: `Bearer ${SUPABASE_KEY}`,
              "Content-Type": file.type,
            },
            body: file,
          }
        );

        if (!uploadResponse.ok) {
          throw new Error(await uploadResponse.text());
        }

        uploadedPaths.push(path);
      }

      await fetch(
        `${SUPABASE_URL}/rest/v1/candidates?id=eq.${candidateId}`,
        {
          method: "PATCH",
          headers: {
            apikey: SUPABASE_KEY,
            Authorization: `Bearer ${SUPABASE_KEY}`,
            "Content-Type": "application/json",
            Prefer: "return=minimal",
          },
          body: JSON.stringify({
            photo_paths: uploadedPaths,
          }),
        }
      );

      const link =
        `${window.location.origin}/moje-registrace?token=${editToken}`;

      setMsg(
        "Registrace včetně fotografií byla úspěšně odeslána."
      );
      setMyLink(link);

      form.reset();
      setRole("");
      setActing([]);
      setSelectedCountry("Česká republika");
      setSelectedRegion("");
      setSelectedCity("");
    } catch (error) {
      console.error(error);
      setErr(
        "Registraci se nepodařilo odeslat. Zkus to prosím znovu."
      );
    } finally {
      setSending(false);
    }
  }

  async function copyLink() {
    if (!myLink) return;

    try {
      await navigator.clipboard.writeText(myLink);
      setCopied(true);

      setTimeout(() => {
        setCopied(false);
      }, 3000);
    } catch {
      setErr(
        "Odkaz se nepodařilo zkopírovat. Podrž odkaz a zkopíruj ho ručně."
      );
    }
  }

  return (
    <>
      <header className="top">
        <div className="logo">
          🎬 <span>LEXAPA CASTING</span>
        </div>

        <Link className="btn" href="/">
          Zpět
        </Link>
      </header>

      <main className="section">
        <div
          className="card"
          style={{
            maxWidth: 850,
            margin: "auto",
          }}
        >
          <div className="eyebrow">
            REGISTRACE DO CASTINGU
          </div>

          <h1>Přihlaš svůj profil</h1>

          <p className="muted">
            Vyplň údaje pravdivě. Profil bude nejdříve
            zkontrolován pořadatelem.
          </p>

          {msg && (
            <div className="success">
              {msg}
            </div>
          )}

          {err && (
            <div className="error">
              {err}
            </div>
          )}

          <div style={{display:"flex",justifyContent:"flex-end",gap:12,marginBottom:16}}><strong>🇨🇿 CZ</strong><Link href="/registration">🇬🇧 EN</Link></div>
          <form onSubmit={submit}>
            <div className="grid">
              <div className="field">
                <label>Jméno *</label>
                <input name="first_name" required />
              </div>

              <div className="field">
                <label>Příjmení *</label>
                <input name="last_name" required />
              </div>

              <div className="field">
                <label>Věk *</label>
                <input
                  name="age"
                  type="number"
                  min="1"
                  max="100"
                  required
                />
              </div>

              <div className="field">
                <label>Pohlaví *</label>
                <select name="gender" required>
                  <option value="">Vyberte</option>
                  <option value="male">Muž / chlapec</option>
                  <option value="female">Žena / dívka</option>
                </select>
              </div>

              <div className="field">
                <label>Země bydliště *</label>
                <select name="country" value={selectedCountry} onChange={(e) => { setSelectedCountry(e.target.value); setSelectedRegion(""); setSelectedCity(""); }} required>
                  {europeanCountries.map((country) => <option key={country} value={country}>{country}</option>)}
                </select>
              </div>
              {(selectedCountry === "Česká republika" || selectedCountry === "Slovensko") && (
                <div className="field">
                  <label>Kraj *</label>
                  <select name="kraj" value={selectedRegion} onChange={(e) => { setSelectedRegion(e.target.value); setSelectedCity(""); }} required>
                    <option value="">Vyberte kraj</option>
                    {regions.filter((region) => selectedCountry === "Slovensko" ? region.includes("(Slovensko)") : !region.includes("(Slovensko)")).map((region) => <option key={region} value={region}>{region}</option>)}
                  </select>
                </div>
              )}
              <div className="field">
                <label>Město *</label>
                {(selectedCountry === "Česká republika" || selectedCountry === "Slovensko") ? (
                  <select name="city" value={selectedCity} onChange={(e) => setSelectedCity(e.target.value)} disabled={!selectedRegion} required>
                    <option value="">{selectedRegion ? "Vyberte město" : "Nejdříve vyberte kraj"}</option>
                    {cities.map((city) => <option key={city} value={city}>{city}</option>)}
                  </select>
                ) : (
                  <input name="city" value={selectedCity} onChange={(e) => setSelectedCity(e.target.value)} placeholder="Zadejte město bydliště" required maxLength={120} />
                )}
              </div>

              <div className="field">
                <label>Telefon *</label>
                <input name="phone" type="tel" required />
              </div>

              <div className="field">
                <label>E-mail *</label>
                <input
                  name="email" required
                  type="email"
                />
              </div>

              <div className="field">
                <label>Role / typ *</label>
                <select name="role" required value={role} onChange={e => { setRole(e.target.value); setActing([]); }}>
                  <option value="">Vyberte</option>
                  <option>Herec / herečka</option>
                  <option>Komparz</option>
                  <option value="FE">FE – výrazný komparz</option>
                  <option value="EPI">EPI – epizodní role</option>
                  <option value="Profesionální herec / herečka">Profesionální herec / herečka</option>
                  <option>Statista</option>
                  <option>Model / modelka</option>
                  <option>Kaskadér</option>
                  <option>Filmový štáb</option>
                  <option>Jiné</option>
                </select>
              </div>

              {["Herec / herečka", "Profesionální herec / herečka", "FE", "EPI"].includes(role) && (
                <div className="field full">
                  <label>Herecké vzdělání a zkušenosti *</label>
                  <p className="muted">Vyberte alespoň jednu možnost. Bez hereckých zkušeností zvolte Komparz.</p>
                  <div style={{marginBottom:12}}><label style={{display:"flex",alignItems:"center",gap:8}}><input style={{width:"auto"}} type="checkbox" checked={acting.includes("school")} onChange={e => setActing(old => e.target.checked ? [...old,"school"] : old.filter(v => v !== "school"))} />Herecká škola / konzervatoř</label>
                  {acting.includes("school") && <div className="grid"><div className="field"><label htmlFor="school_name">Název školy *</label><input id="school_name" name="school_name" required maxLength={500} /></div><div className="field"><label htmlFor="school_subject">Studovaný obor *</label><input id="school_subject" name="school_subject" required maxLength={500} /></div></div>}</div>
<div style={{marginBottom:12}}><label style={{display:"flex",alignItems:"center",gap:8}}><input style={{width:"auto"}} type="checkbox" checked={acting.includes("theatre")} onChange={e => setActing(old => e.target.checked ? [...old,"theatre"] : old.filter(v => v !== "theatre"))} />Divadelní zkušenosti</label>
                  {acting.includes("theatre") && <div className="grid"><div className="field"><label htmlFor="theatre_name">Název divadla *</label><input id="theatre_name" name="theatre_name" required maxLength={500} /></div><div className="field"><label htmlFor="theatre_roles">Odehrané role *</label><input id="theatre_roles" name="theatre_roles" required maxLength={500} /></div></div>}</div>
<div style={{marginBottom:12}}><label style={{display:"flex",alignItems:"center",gap:8}}><input style={{width:"auto"}} type="checkbox" checked={acting.includes("film")} onChange={e => setActing(old => e.target.checked ? [...old,"film"] : old.filter(v => v !== "film"))} />Film, seriály, reklamy, FE nebo EPI role</label>
                  {acting.includes("film") && <div className="grid"><div className="field"><label htmlFor="film_roles">Název projektu a role *</label><input id="film_roles" name="film_roles" required maxLength={500} /></div></div>}</div>
                </div>
              )}

              <div className="field">
                <label>Výška (cm) *</label>
                <input
                  name="height_cm" required
                  type="number"
                />
              </div>

              <div className="field">
                <label>Obvod hrudníku (cm) *</label>
                <input name="chest_cm" required type="number" min="30" max="200" />
              </div>

              <div className="field">
                <label>Obvod pasu (cm) *</label>
                <input name="waist_cm" required type="number" min="30" max="200" />
              </div>

              <div className="field">
                <label>Obvod boků (cm) *</label>
                <input name="hips_cm" required type="number" min="30" max="200" />
              </div>

              <div className="field">
                <label>Vnitřní délka nohy (cm) *</label>
                <input name="inseam_cm" required type="number" min="20" max="140" />
              </div>

              <div className="field">
                <label>Velikost bot (EU) *</label>
                <input name="shoe_size" required type="number" min="15" max="55" step="0.5" />
              </div>

              <div className="field">
                <label>Řidičský průkaz *</label>
                <select name="has_driving_license" required defaultValue=""><option value="">Vyberte</option><option value="no">Ne</option><option value="yes">Ano</option></select>
              </div>
              <div className="field">
                <label>Vlastní auto *</label>
                <select name="has_own_car" required defaultValue=""><option value="">Vyberte</option><option value="no">Ne</option><option value="yes">Ano</option></select>
              </div>
              <div className="field"><label>Barva vlasů *</label><select name="hair_color" required defaultValue=""><option value="">Vyberte</option><option value="Hnědé">Hnědé</option><option value="Černé">Černé</option><option value="Blond">Blond</option><option value="Zrzavé">Zrzavé</option><option value="Šedé">Šedé</option><option value="Bílé">Bílé</option><option value="Bez vlasů">Bez vlasů</option><option value="Jiné">Jiné</option></select></div>
<div className="field"><label>Barva očí *</label><select name="eye_color" required defaultValue=""><option value="">Vyberte</option><option value="Hnědé">Hnědé</option><option value="Modré">Modré</option><option value="Zelené">Zelené</option><option value="Šedé">Šedé</option><option value="Oříškové">Oříškové</option><option value="Jiné">Jiné</option></select></div>
              <div className="field"><label>Konfekční velikost *</label><input name="clothing_size" required placeholder="např. M / 38" /></div>
              <div className="field"><label>Velikost kalhot *</label><input name="trouser_size" required placeholder="např. 32 / 40" /></div>
              <div className="field"><label>Obvod hlavy (cm) *</label><input name="head_cm" required type="number" min="30" max="80" step="0.5" /></div>
              <div className="field full"><label>Jazyky *</label><input name="languages" required placeholder="např. angličtina, němčina, italština" /></div>
              <div className="field full"><label>Dovednosti *</label><textarea name="skills" required placeholder="Uveďte dovednosti nebo napište Žádné" /></div>

              <div className="field full">
                <label>Zkušenosti *</label>

                <textarea
                  name="experience" required
                  placeholder="Herectví, divadlo, film, reklama nebo žádné zkušenosti"
                />
              </div>

              <div className="field full">
                <label>Dostupnost / poznámka *</label>

                <textarea name="availability" required placeholder="K dispozici / bez omezení" />
              </div>

              <div className="field full">
                <label>Máte zájem o profesionální přefocení do databáze LEXAPA CASTING za 600 Kč? *</label>
                <select name="professional_photoshoot_interest" required defaultValue="">
                  <option value="">Vyberte možnost</option>
                  <option value="yes">Ano</option>
                  <option value="no">Ne</option>
                </select>
                <a href="/fotoatelier#rezervace" target="_blank" rel="noopener" style={{color:"#ffffff",textDecoration:"underline"}}>
                  Rezervovat přefocení ve fotoateliéru (otevře se v nové kartě)
                </a>
              </div>

              <div className="field full">
                <label>Fotografie * (1–10)</label>

                <input
                  name="photos"
                  type="file"
                  accept="image/*"
                  multiple
                  required
                />

                <div
                  className="muted"
                  style={{
                    fontSize: 12,
                    marginTop: 6,
                  }}
                >
                  Max. 10 fotografií, 15 MB každá. Před odesláním se fotografie automaticky optimalizují pro rychlé a kvalitní zobrazení.
                </div>
              </div>
              <div className="field full">
                <label>Herecký showreel / odkaz na video {["Herec / herečka","Profesionální herec / herečka"].includes(role) ? "*" : "(nepovinné)"}</label>
                <input name="showreel_url" type="url" placeholder="https://..." required={["Herec / herečka","Profesionální herec / herečka"].includes(role)} />
                <p className="muted">YouTube, Vimeo nebo sdílený odkaz na video dostupné castingovému týmu.</p>
              </div>
            </div>

            <button
              className="btn primary"
              type="submit"
              disabled={sending}
            >
              {sending
                ? "Odesílám registraci a fotografie..."
                : "Odeslat registraci"}
            </button>

            {myLink && (
              <div role="dialog" aria-modal="true" aria-labelledby="registration-complete" style={{position:"fixed",inset:0,zIndex:9999,background:"rgba(0,0,0,.85)",display:"flex",alignItems:"center",justifyContent:"center",padding:16,overflowY:"auto"}}>
                <div style={{width:"100%",maxWidth:560,maxHeight:"90dvh",overflowY:"auto",boxSizing:"border-box",background:"#161616",color:"#fff",border:"1px solid #cba65b",borderRadius:18,padding:"24px 20px",boxShadow:"0 16px 70px #000",textAlign:"center"}}>
                  <div aria-hidden="true" style={{fontSize:48,color:"#76d49a"}}>✓</div>
                  <h2 id="registration-complete" style={{fontSize:26,margin:"8px 0",color:"#fff"}}>Profil byl úspěšně dokončen!</h2>
                  <p style={{fontSize:17,color:"#fff"}}>Váš profil byl odeslán ke kontrole týmu LEXAPA CASTING.</p>
                  <div style={{background:"#292318",border:"1px solid #cba65b",borderRadius:10,padding:14,margin:"20px 0",textAlign:"left"}}>
                    <strong style={{fontSize:18,color:"#f3d28b"}}>DŮLEŽITÉ: Uložte si svůj osobní odkaz</strong>
                    <p style={{fontSize:15,color:"#fff"}}>Pomocí tohoto odkazu se kdykoliv vrátíte ke svému profilu a můžete jej upravit. Odkaz nikomu nepředávejte.</p>
                    <textarea aria-label="Osobní odkaz na profil" value={myLink} readOnly rows={4} onFocus={e=>e.currentTarget.select()} style={{width:"100%",boxSizing:"border-box",background:"#fff",color:"#111",fontSize:16,lineHeight:1.5,padding:12,borderRadius:8,overflowWrap:"anywhere",resize:"none"}} />
                    <button type="button" onClick={copyLink} autoFocus style={{width:"100%",padding:14,marginTop:10,background:"#e6bd68",color:"#111",border:0,borderRadius:8,fontSize:17,fontWeight:700,cursor:"pointer"}}>{copied ? "✓ Odkaz zkopírován" : "Zkopírovat osobní odkaz"}</button>
                  </div>
                  <a href={myLink} className="btn" style={{display:"block",padding:12,color:"#fff",textDecoration:"none"}}>Otevřít můj profil</a>
                  <button type="button" onClick={()=>{setMyLink("");setMsg("");}} style={{marginTop:12,padding:10,background:"transparent",color:"#ddd",border:0,textDecoration:"underline",cursor:"pointer"}}>Zavřít potvrzení</button>
                </div>
              </div>
            )}
          </form>
        </div>
      </main>
    </>
  );
}
