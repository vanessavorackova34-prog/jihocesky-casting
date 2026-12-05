"use client";

import { useState } from "react";
import Link from "next/link";
import { regions, getCitiesForRegion } from "../../lib/locations";
import { europeanCountries } from "../../lib/countries";

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const SUPABASE_KEY = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!;

const MAX_PHOTOS = 10;
const MAX_FILE_SIZE = 10 * 1024 * 1024;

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
    if (["Herec / herečka","Profesionální herec / herečka"].includes(String(f.get("role"))) && !showreel) { setErr("Please provide your showreel link."); return; }
    if (showreel && !/^https:\/\//i.test(showreel)) { setErr("Use a valid HTTPS video link."); return; }
    const actingDetails: string[] = [];
    if (["Herec / herečka", "Profesionální herec / herečka", "FE", "EPI"].includes(String(f.get("role")))) {
      const groups = [{"key":"school","label":"Acting school / conservatory","fields":[{"name":"school_name","label":"School name"},{"name":"school_subject","label":"Field of study"}]},{"key":"theatre","label":"Theatre experience","fields":[{"name":"theatre_name","label":"Theatre name"},{"name":"theatre_roles","label":"Roles performed"}]},{"key":"film","label":"Film, television, commercials, FE or EPI roles","fields":[{"name":"film_roles","label":"Project title and role"}]}];
      if (!acting.length) { setErr("Select at least one acting qualification or choose Background actor."); return; }
      for (const group of groups.filter(g => acting.includes(g.key))) {
        const values = group.fields.map(field => String(f.get(field.name) || "").trim());
        if (values.some(v => !v)) { setErr("Complete all selected acting details."); return; }
        actingDetails.push(group.label + ": " + group.fields.map((field,i) => field.label + ": " + values[i]).join("; "));
      }
    }

    const photos = f.getAll("photos").filter(
      (item): item is File =>
        item instanceof File && item.size > 0
    );

    if (photos.length < 1 || photos.length > MAX_PHOTOS) {
      setErr(
        "Please upload between one and five photos."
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
        "Photos must be images, each no larger than 10 MB."
      );
      return;
    }

    if ((selectedCountry === "Česká republika" || selectedCountry === "Slovensko") && !selectedRegion) {
      setErr("Please select a region.");
      return;
    }

    if (!selectedCity.trim()) {
      setErr("Please select a city.");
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
        "Your registration and photos have been submitted."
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
        "Registration failed. Please try again."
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
          Back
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
            CASTING REGISTRATION
          </div>

          <h1>Register your profile</h1>

          <p className="muted">
            Please provide accurate details. Your profile will first be
            reviewed by our casting team.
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

          <div style={{display:"flex",justifyContent:"flex-end",gap:12,marginBottom:16}}><Link href="/registrace">🇨🇿 CZ</Link><strong>🇬🇧 EN</strong></div>
          <form onSubmit={submit}>
            <div className="grid">
              <div className="field">
                <label>First name *</label>
                <input name="first_name" required />
              </div>

              <div className="field">
                <label>Last name *</label>
                <input name="last_name" required />
              </div>

              <div className="field">
                <label>Age *</label>
                <input
                  name="age"
                  type="number"
                  min="1"
                  max="100"
                  required
                />
              </div>

              <div className="field">
                <label>Gender *</label>
                <select name="gender" required>
                  <option value="">Select</option>
                  <option value="male">Male</option>
                  <option value="female">Female</option>
                </select>
              </div>

              <div className="field">
                <label>Country of residence *</label>
                <select name="country" value={selectedCountry} onChange={(e) => { setSelectedCountry(e.target.value); setSelectedRegion(""); setSelectedCity(""); }} required>
                  {europeanCountries.map((country) => <option key={country} value={country}>{country}</option>)}
                </select>
              </div>
              {(selectedCountry === "Česká republika" || selectedCountry === "Slovensko") && (
                <div className="field">
                  <label>Region *</label>
                  <select name="kraj" value={selectedRegion} onChange={(e) => { setSelectedRegion(e.target.value); setSelectedCity(""); }} required>
                    <option value="">Select kraj</option>
                    {regions.filter((region) => selectedCountry === "Slovensko" ? region.includes("(Slovensko)") : !region.includes("(Slovensko)")).map((region) => <option key={region} value={region}>{region}</option>)}
                  </select>
                </div>
              )}
              <div className="field">
                <label>City *</label>
                {(selectedCountry === "Česká republika" || selectedCountry === "Slovensko") ? (
                  <select name="city" value={selectedCity} onChange={(e) => setSelectedCity(e.target.value)} disabled={!selectedRegion} required>
                    <option value="">{selectedRegion ? "Select město" : "Select a region first"}</option>
                    {cities.map((city) => <option key={city} value={city}>{city}</option>)}
                  </select>
                ) : (
                  <input name="city" value={selectedCity} onChange={(e) => setSelectedCity(e.target.value)} placeholder="Enter your city" required maxLength={120} />
                )}
              </div>

              <div className="field">
                <label>Phone *</label>
                <input name="phone" type="tel" required />
              </div>

              <div className="field">
                <label>Email *</label>
                <input
                  name="email" required
                  type="email"
                />
              </div>

              <div className="field">
                <label>Role / type *</label>
                <select name="role" required value={role} onChange={e => { setRole(e.target.value); setActing([]); }}>
                  <option value="">Select</option>
                  <option value="Herec / herečka">Actor</option>
                  <option value="Komparz">Background actor</option>
                  <option value="FE">Featured extra (FE)</option>
                  <option value="EPI">Episodic role (EPI)</option>
                  <option value="Profesionální herec / herečka">Professional actor</option>
                  <option value="Statista">Extra</option>
                  <option value="Model / modelka">Model</option>
                  <option value="Kaskadér">Stunt performer</option>
                  <option value="Filmový štáb">Film crew</option>
                  <option value="Jiné">Other</option>
                </select>
              </div>

              {["Herec / herečka", "Profesionální herec / herečka", "FE", "EPI"].includes(role) && (
                <div className="field full">
                  <label>Acting qualifications and experience *</label>
                  <p className="muted">Select at least one option. Without acting experience, choose Background actor.</p>
                  <div style={{marginBottom:12}}><label style={{display:"flex",alignItems:"center",gap:8}}><input style={{width:"auto"}} type="checkbox" checked={acting.includes("school")} onChange={e => setActing(old => e.target.checked ? [...old,"school"] : old.filter(v => v !== "school"))} />Acting school / conservatory</label>
                  {acting.includes("school") && <div className="grid"><div className="field"><label htmlFor="school_name">School name *</label><input id="school_name" name="school_name" required maxLength={500} /></div><div className="field"><label htmlFor="school_subject">Field of study *</label><input id="school_subject" name="school_subject" required maxLength={500} /></div></div>}</div>
<div style={{marginBottom:12}}><label style={{display:"flex",alignItems:"center",gap:8}}><input style={{width:"auto"}} type="checkbox" checked={acting.includes("theatre")} onChange={e => setActing(old => e.target.checked ? [...old,"theatre"] : old.filter(v => v !== "theatre"))} />Theatre experience</label>
                  {acting.includes("theatre") && <div className="grid"><div className="field"><label htmlFor="theatre_name">Theatre name *</label><input id="theatre_name" name="theatre_name" required maxLength={500} /></div><div className="field"><label htmlFor="theatre_roles">Roles performed *</label><input id="theatre_roles" name="theatre_roles" required maxLength={500} /></div></div>}</div>
<div style={{marginBottom:12}}><label style={{display:"flex",alignItems:"center",gap:8}}><input style={{width:"auto"}} type="checkbox" checked={acting.includes("film")} onChange={e => setActing(old => e.target.checked ? [...old,"film"] : old.filter(v => v !== "film"))} />Film, television, commercials, FE or EPI roles</label>
                  {acting.includes("film") && <div className="grid"><div className="field"><label htmlFor="film_roles">Project title and role *</label><input id="film_roles" name="film_roles" required maxLength={500} /></div></div>}</div>
                </div>
              )}

              <div className="field">
                <label>Height (cm) *</label>
                <input
                  name="height_cm" required
                  type="number"
                />
              </div>

              <div className="field">
                <label>Chest (cm) *</label>
                <input name="chest_cm" required type="number" min="30" max="200" />
              </div>

              <div className="field">
                <label>Waist (cm) *</label>
                <input name="waist_cm" required type="number" min="30" max="200" />
              </div>

              <div className="field">
                <label>Hips (cm) *</label>
                <input name="hips_cm" required type="number" min="30" max="200" />
              </div>

              <div className="field">
                <label>Inseam (cm) *</label>
                <input name="inseam_cm" required type="number" min="20" max="140" />
              </div>

              <div className="field">
                <label>Shoe size (EU) *</label>
                <input name="shoe_size" required type="number" min="15" max="55" step="0.5" />
              </div>

              <div className="field">
                <label>Driving licence *</label>
                <select name="has_driving_license" required defaultValue=""><option value="">Select</option><option value="no">No</option><option value="yes">Yes</option></select>
              </div>
              <div className="field">
                <label>Own car *</label>
                <select name="has_own_car" required defaultValue=""><option value="">Select</option><option value="no">No</option><option value="yes">Yes</option></select>
              </div>
              <div className="field"><label>Hair color *</label><select name="hair_color" required defaultValue=""><option value="">Select</option><option value="Hnědé">Brown</option><option value="Černé">Black</option><option value="Blond">Blond</option><option value="Zrzavé">Red</option><option value="Šedé">Grey</option><option value="Bílé">White</option><option value="Bez vlasů">Bald</option><option value="Jiné">Other</option></select></div>
<div className="field"><label>Eye color *</label><select name="eye_color" required defaultValue=""><option value="">Select</option><option value="Hnědé">Brown</option><option value="Modré">Blue</option><option value="Zelené">Green</option><option value="Šedé">Grey</option><option value="Oříškové">Hazel</option><option value="Jiné">Other</option></select></div>
              <div className="field"><label>Clothing size *</label><input name="clothing_size" required placeholder="např. M / 38" /></div>
              <div className="field"><label>Trouser size *</label><input name="trouser_size" required placeholder="např. 32 / 40" /></div>
              <div className="field"><label>Head circumference (cm) *</label><input name="head_cm" required type="number" min="30" max="80" step="0.5" /></div>
              <div className="field full"><label>Languages *</label><input name="languages" required placeholder="např. angličtina, němčina, italština" /></div>
              <div className="field full"><label>Skills *</label><textarea name="skills" required placeholder="List skills or enter None" /></div>

              <div className="field full">
                <label>Experience *</label>

                <textarea
                  name="experience" required
                  placeholder="Acting, theatre, film, commercials, or none"
                />
              </div>

              <div className="field full">
                <label>Availability / notes *</label>

                <textarea name="availability" required placeholder="Available / no restrictions" />
              </div>

              <div className="field full">
                <label>Would you like a professional profile photo session for CZK 600? *</label>
                <select name="professional_photoshoot_interest" required defaultValue="">
                  <option value="">Select an option</option>
                  <option value="yes">Yes</option>
                  <option value="no">No</option>
                </select>
              </div>

              <div className="field full">
                <label>Photos * (1–10)</label>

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
                  Up to 10 photos, 10 MB each. Photos are optimized automatically before upload.
                </div>
              </div>
              <div className="field full">
                <label>Acting showreel / video link {["Herec / herečka","Profesionální herec / herečka"].includes(role) ? "*" : "(optional)"}</label>
                <input name="showreel_url" type="url" placeholder="https://..." required={["Herec / herečka","Profesionální herec / herečka"].includes(role)} />
                <p className="muted">YouTube, Vimeo or a shared video link accessible to the casting team.</p>
              </div>
            </div>

            <button
              className="btn primary"
              type="submit"
              disabled={sending}
            >
              {sending
                ? "Submitting registration and photos..."
                : "Submit registration"}
            </button>

            {myLink && (
              <div role="dialog" aria-modal="true" aria-labelledby="registration-complete" style={{position:"fixed",inset:0,zIndex:9999,background:"rgba(0,0,0,.85)",display:"flex",alignItems:"center",justifyContent:"center",padding:16,overflowY:"auto"}}>
                <div style={{width:"100%",maxWidth:560,maxHeight:"90dvh",overflowY:"auto",boxSizing:"border-box",background:"#161616",color:"#fff",border:"1px solid #cba65b",borderRadius:18,padding:"24px 20px",boxShadow:"0 16px 70px #000",textAlign:"center"}}>
                  <div aria-hidden="true" style={{fontSize:48,color:"#76d49a"}}>✓</div>
                  <h2 id="registration-complete" style={{fontSize:26,margin:"8px 0",color:"#fff"}}>Profile completed!</h2>
                  <p style={{fontSize:17,color:"#fff"}}>Your profile has been submitted for review by LEXAPA CASTING.</p>
                  <div style={{background:"#292318",border:"1px solid #cba65b",borderRadius:10,padding:14,margin:"20px 0",textAlign:"left"}}>
                    <strong style={{fontSize:18,color:"#f3d28b"}}>IMPORTANT: Save your personal link</strong>
                    <p style={{fontSize:15,color:"#fff"}}>Use this link to access and update your profile later. Keep it private.</p>
                    <textarea aria-label="Personal profile link" value={myLink} readOnly rows={4} onFocus={e=>e.currentTarget.select()} style={{width:"100%",boxSizing:"border-box",background:"#fff",color:"#111",fontSize:16,lineHeight:1.5,padding:12,borderRadius:8,overflowWrap:"anywhere",resize:"none"}} />
                    <button type="button" onClick={copyLink} autoFocus style={{width:"100%",padding:14,marginTop:10,background:"#e6bd68",color:"#111",border:0,borderRadius:8,fontSize:17,fontWeight:700,cursor:"pointer"}}>{copied ? "✓ Link copied" : "Copy personal link"}</button>
                  </div>
                  <a href={myLink} className="btn" style={{display:"block",padding:12,color:"#fff",textDecoration:"none"}}>Open my profile</a>
                  <button type="button" onClick={()=>{setMyLink("");setMsg("");}} style={{marginTop:12,padding:10,background:"transparent",color:"#ddd",border:0,textDecoration:"underline",cursor:"pointer"}}>Close confirmation</button>
                </div>
              </div>
            )}
          </form>
        </div>
      </main>
    </>
  );
}
