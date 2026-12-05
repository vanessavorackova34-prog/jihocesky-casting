"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { createBrowserClient } from "@supabase/ssr";
import {
  regions,
  getCitiesForRegion,
} from "../../lib/locations";
import { europeanCountries } from "../../lib/countries";

type Candidate = {
  id: string;
  first_name: string;
  last_name: string;
  age: number;
  country: string | null;
  kraj: string | null;
  city: string | null;
  phone: string | null;
  email: string | null;
  role: string;
  showreel_url: string | null;
  hair_color: string | null;
  eye_color: string | null;
  height_cm: number | null;
  height_centimetres: number | null;
  experience: string | null;
  availability: string | null;
  professional_photoshoot_interest: boolean | null;
  has_driving_license: boolean | null;
  has_own_car: boolean | null;
  clothing_size: string | null;
  trouser_size: string | null;
  head_cm: number | null;
  languages: string | null;
  skills: string | null;
  status: string | null;
  gender: string | null;
  photo_paths?: string[] | null;
  photos?: string[];
  photoOriginals?: string[];
};

export default function AdminPage() {
  const router = useRouter();

  const [candidates, setCandidates] = useState<Candidate[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [photoshootCount, setPhotoshootCount] = useState<number | null>(null);
  const [photoshootCountError, setPhotoshootCountError] = useState("");
  const [loadingStage, setLoadingStage] = useState("Spouštím načítání");

  const [filter, setFilter] =
    useState<"pending" | "approved" | "rejected">("pending");

  const [roleFilter, setRoleFilter] = useState("Všichni");
  const [genderFilter, setGenderFilter] = useState("Všichni");
  const [ageFilter, setAgeFilter] = useState("Všichni");

  const [countryFilter, setCountryFilter] = useState("");
  const [regionFilter, setRegionFilter] = useState("");
  const [cityFilter, setCityFilter] = useState("");

  const [search, setSearch] = useState("");
  const [smart, setSmart] = useState("");
  const [smartQuery, setSmartQuery] = useState("");
  const [photoshootFilter, setPhotoshootFilter] = useState("Všichni");
  const [transportFilter, setTransportFilter] = useState("Všichni");
  const [minHeight, setMinHeight] = useState("");
  const [maxHeight, setMaxHeight] = useState("");

  const [selectedCandidate, setSelectedCandidate] =
    useState<Candidate | null>(null);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [editingCandidate, setEditingCandidate] = useState<Candidate | null>(null);
  const [editFiles, setEditFiles] = useState<File[]>([]);
  const [savingEdit, setSavingEdit] = useState(false);
  const [replacePhotos, setReplacePhotos] = useState(false);
  const [internalData, setInternalData] = useState<{favorite:boolean;verified:boolean;internal_note:string;photo_status:string}>({favorite:false,verified:false,internal_note:"",photo_status:""});
  const [candidateHistory, setCandidateHistory] = useState<{casting_status:string;attendance_status:string;casting_projects:{name:string;filming_date:string|null}|null}[]>([]);
  const [projects, setProjects] = useState<{id:string;name:string}[]>([]);

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;

  const key =
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  const supabase =
    url && key
      ? createBrowserClient(url, key)
      : null;

  useEffect(() => {
    loadCandidates();
  }, []);

  useEffect(() => {
    if (!loading) return;
    const timer = setTimeout(() => {
      setError((previous) => previous || "Načítání trvá příliš dlouho. Fáze: " + loadingStage + ". Zkuste znovu načíst stránku.");
      setLoading(false);
    }, 12000);
    return () => clearTimeout(timer);
  }, [loading, loadingStage]);

  async function loadCandidates() {
    setLoading(true);
    setError("");
    setPhotoshootCountError("");
    setPhotoshootCount(null);

    if (!supabase) {
      setError("Web není připojený k databázi.");
      setLoading(false);
      return;
    }

    setLoadingStage("Ověření přihlášení");
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      router.push("/prihlaseni");
      return;
    }

    setLoadingStage("Načítání registrací");
    const allCandidates: Candidate[] = [];
    let loadError: string | null = null;
    for (let offset = 0; ; offset += 500) {
      const { data: page, error: pageError } = await supabase
        .from("candidates")
        .select("*")
        .order("id", { ascending: true })
        .range(offset, offset + 499);
      if (pageError) {
        loadError = pageError.message;
        break;
      }
      allCandidates.push(...((page || []) as Candidate[]));
      setLoadingStage("Načteno " + allCandidates.length + " registrací");
      if (!page || page.length < 500) break;
    }

    if (loadError) {
      setError("Chyba Supabase: " + loadError);
      setLoading(false);
      return;
    }

    const initialCandidates: Candidate[] =
      allCandidates.map((candidate) => {
        const paths = Array.isArray(
          candidate.photo_paths
        )
          ? candidate.photo_paths
          : [];

        const photos = paths.map((path: string) =>
          supabase.storage.from("fotky-hercu").getPublicUrl(path).data.publicUrl
        );

        const photoOriginals = paths.map((path: string) =>
          supabase.storage
            .from("fotky-hercu")
            .getPublicUrl(path).data.publicUrl
        );

        return {
          ...candidate,
          photos,
          photoOriginals,
        };
      });

    setCandidates(initialCandidates);
    setPhotoshootCount(initialCandidates.filter(c => c.professional_photoshoot_interest === true).length);
    setLoading(false);

    // Recover only profiles without saved paths. Avoid hundreds of redundant
    // Storage requests on every admin page load.
    const queue = initialCandidates.filter(
      (candidate) => !candidate.photo_paths?.length
    );

    async function worker() {
      while (queue.length > 0) {
        const candidate = queue.shift();
        if (!candidate) return;

        const { data: files, error: listError } = await supabase.storage
          .from("fotky-hercu")
          .list(candidate.id, { limit: 100, sortBy: { column: "name", order: "asc" } });

        if (listError || !files) continue;

        const paths = files
          .filter((file) => /\.(jpe?g|png|webp|heic|heif)$/i.test(file.name))
          .map((file) => `${candidate.id}/${file.name}`);

        if (!paths.length) continue;

        const photos = paths.map(
          (path) => supabase.storage.from("fotky-hercu").getPublicUrl(path).data.publicUrl
        );

        setCandidates((current) =>
          current.map((item) =>
            item.id === candidate.id
              ? { ...item, photos, photoOriginals: photos }
              : item
          )
        );
      }
    }

    await Promise.all(Array.from({ length: 4 }, () => worker()));
  }

  async function createProjectFromSelection() {
    if (!supabase || selectedIds.length === 0) return;
    const name = window.prompt("Název projektu / natáčení:");
    if (!name?.trim()) return;
    const { data: project, error } = await supabase.from("casting_projects").insert({ name: name.trim() }).select("id").single();
    if (error || !project) { alert("Projekt se nepodařilo vytvořit: " + (error?.message || "")); return; }
    const rows = selectedIds.map(candidate_id => ({ project_id: project.id, candidate_id }));
    const { error: linkError } = await supabase.from("project_candidates").insert(rows);
    if (linkError) { alert("Projekt vznikl, ale nepodařilo se přiřadit všechny kandidáty: " + linkError.message); return; }
    alert(`Projekt „${name.trim()}“ vytvořen. Přiřazeno kandidátů: ${selectedIds.length}.`);
  }

  async function addSelectionToExistingProject() {
    if (!supabase || selectedIds.length === 0) return;
    if (projects.length === 0) {
      alert("Nejdřív vytvoř projekt.");
      return;
    }
    const menu = projects.map((p, i) => (i + 1) + ". " + p.name).join(String.fromCharCode(10));
    const answer = window.prompt("Vyber číslo projektu:" + String.fromCharCode(10) + menu);
    if (!answer) return;
    const project = projects[Number(answer) - 1];
    if (!project) {
      alert("Neplatný výběr projektu.");
      return;
    }
    const rows = selectedIds.map((candidate_id) => ({ project_id: project.id, candidate_id }));
    const { error } = await supabase.from("project_candidates").upsert(rows, {
      onConflict: "project_id,candidate_id",
      ignoreDuplicates: true,
    });
    if (error) {
      alert("Kandidáty se nepodařilo přidat: " + error.message);
      return;
    }
    alert("Vybraní kandidáti byli přidáni do projektu " + project.name + ".");
  }

  function openBulkSms() {
    const selected = candidates.filter(
      (candidate) =>
        selectedIds.includes(candidate.id) &&
        candidate.phone?.trim()
    );

    if (selected.length === 0) {
      alert("Vyber alespoň jednoho člověka s telefonním číslem.");
      return;
    }

    const filmingName = window.prompt(
      "Název natáčení / projektu:",
      ""
    );
    if (!filmingName?.trim()) return;

    const defaultMessage =
      `Dobrý den, byli jste vybráni na natáčení „${filmingName.trim()}“. Další informace k natáčení Vám zašleme. LEXAPA CASTING`;

    const message = window.prompt(
      `Text SMS pro ${selected.length} vybraných lidí (můžete jej upravit):`,
      defaultMessage
    );
    if (!message?.trim()) return;

    const phones = selected
      .map((candidate) =>
        candidate.phone!.replace(/[^+\d]/g, "")
      )
      .filter(Boolean);

    window.location.href =
      `sms:${phones.join(",")}?&body=${encodeURIComponent(message.trim())}`;
  }

  async function copyPhotoSms(kind: "phones" | "message") {
    const phones = Array.from(new Set(candidates
      .filter(candidate => selectedIds.includes(candidate.id) && candidate.phone?.trim())
      .map(candidate => candidate.phone!.replace(/[^+\d]/g, ""))
      .filter(Boolean)));
    const message = "Dobrý den, právě jsme spustili rezervace termínů na profesionální studiové přefocení do castingové databáze v našem novém fotoateliéru LEXAPA v Českých Budějovicích. Cena přefocení je 600 Kč.\n\nSvůj termín si můžete rezervovat zde:\nhttps://databaze.lexapacasting.cz/fotoatelier#rezervace\n\nTěšíme se na vás!\nTým LEXAPA CASTING";
    if (kind === "phones" && !phones.length) {
      alert("Vyber alespoň jednoho člověka s telefonním číslem.");
      return;
    }
    const value = kind === "phones" ? phones.join(", ") : message;
    try {
      await navigator.clipboard.writeText(value);
      alert(kind === "phones" ? `Zkopírováno ${phones.length} telefonních čísel.` : "Text SMS zkopírován.");
    } catch {
      window.prompt("Zkopírujte obsah ručně:", value);
    }
  }

  async function loadInternal(candidateId: string) {
    if (!supabase) return;
    const { data } = await supabase.from("candidate_internal").select("*").eq("candidate_id", candidateId).maybeSingle();
    setInternalData({
      favorite: data?.favorite ?? false,
      verified: data?.verified ?? false,
      internal_note: data?.internal_note ?? "",
      photo_status: data?.photo_status ?? "",
    });
    const { data: history } = await supabase.from("project_candidates")
      .select("casting_status,attendance_status,casting_projects(name,filming_date)")
      .eq("candidate_id", candidateId);
    setCandidateHistory((history as any[]) || []);
  }

  async function saveInternal(candidateId: string, patch: Partial<typeof internalData>) {
    if (!supabase) return;
    const next = { ...internalData, ...patch };
    setInternalData(next);
    const { error } = await supabase.from("candidate_internal").upsert({
      candidate_id: candidateId,
      ...next,
      updated_at: new Date().toISOString(),
    });
    if (error) alert("Interní údaje se nepodařilo uložit: " + error.message);
  }

  async function changeStatus(
    id: string,
    status: string
  ) {
    if (!supabase) return;

    const { data: updated, error } = await supabase
      .from("candidates")
      .update({ status })
      .eq("id", id)
      .select("id,status")
      .maybeSingle();

    if (error || !updated || updated.status !== status) {
      alert("Stav se nepodařilo potvrdit v databázi: " + (error?.message || "Změna nebyla potvrzena. Zkontrolujte oprávnění."));
      return;
    }

    setCandidates((current) =>
      current.map((candidate) =>
        candidate.id === id
          ? { ...candidate, status: updated.status }
          : candidate
      )
    );

    setSelectedCandidate((current) =>
      current && current.id === id
        ? { ...current, status: updated.status }
        : current
    );

    // Re-read the authoritative status to detect a conflicting concurrent update.
    const { data: verified, error: verifyError } = await supabase.from("candidates").select("status").eq("id", id).single();
    if (verifyError || verified?.status !== status) {
      alert("Stav se nepodařilo ověřit. Obnovuji seznam registrací.");
      await loadCandidates();
    }
  }
async function optimizeAdminPhoto(file: File): Promise<File> {
  if (!/^image\/(jpeg|png|webp)$/.test(file.type) || file.size <= 2 * 1024 * 1024) return file;
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const scale = Math.min(1, 3200 / Math.max(img.naturalWidth, img.naturalHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) return file;
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, "image/jpeg", 0.94));
    return blob && blob.size < file.size ? new File([blob], file.name.replace(/\.[^.]+$/, "") + ".jpg", {type:"image/jpeg"}) : file;
  } catch { return file; } finally { URL.revokeObjectURL(url); }
}
  async function saveCandidateEdit() {
    if (!supabase || !editingCandidate || savingEdit) return;
    setSavingEdit(true);
    try {
      const original = candidates.find(c => c.id === editingCandidate.id);
      if (!original) throw new Error("Profil nebyl nalezen.");
      const paths = replacePhotos ? [] : [...(original.photo_paths || [])];
      if (paths.length + editFiles.length > 10) throw new Error("Profil může obsahovat maximálně 10 fotografií.");
      const uploaded: string[] = [];
      try {
        for (const originalFile of editFiles) {
          const file = await optimizeAdminPhoto(originalFile);
          if (!file.type.startsWith("image/")) throw new Error("Lze nahrát pouze obrázky.");
          if (originalFile.size > 50 * 1024 * 1024) throw new Error("Fotografie musí mít nejvýše 50 MB.");
          const ext = (file.name.split(".").pop() || "jpg").toLowerCase().replace(/[^a-z0-9]/g, "");
          const filePath = `${editingCandidate.id}/admin-${crypto.randomUUID()}.${ext}`;
          const { error } = await supabase.storage.from("fotky-hercu").upload(filePath, file, { upsert: false, contentType: file.type });
          if (error) throw error;
          uploaded.push(filePath);
          paths.push(filePath);
        }
        const changes = {
          first_name: editingCandidate.first_name,
          last_name: editingCandidate.last_name,
          phone: editingCandidate.phone,
          email: editingCandidate.email,
          city: editingCandidate.city,
          kraj: editingCandidate.kraj,
          height_cm: editingCandidate.height_cm,
          role: editingCandidate.role,
          showreel_url: editingCandidate.showreel_url || null,
          hair_color: editingCandidate.hair_color || null,
          eye_color: editingCandidate.eye_color || null,
          photo_paths: paths,
        };
        const { data, error } = await supabase.from("candidates").update(changes).eq("id", editingCandidate.id).select("id").single();
        if (error || !data) throw error || new Error("Změny nebyly potvrzeny databází.");
        const photos = paths.map(p => supabase.storage.from("fotky-hercu").getPublicUrl(p).data.publicUrl);
        const updated = { ...original, ...changes, photos, photoOriginals: photos };
        setCandidates(current => current.map(c => c.id === updated.id ? updated : c));
        setSelectedCandidate(updated);
        setEditingCandidate(null);
        setEditFiles([]);
        setReplacePhotos(false);
      } catch (error) {
        if (uploaded.length) await supabase.storage.from("fotky-hercu").remove(uploaded);
        throw error;
      }
    } catch (error) {
      alert("Úpravy se nepodařilo uložit: " + (error instanceof Error ? error.message : String(error)));
    } finally {
      setSavingEdit(false);
    }
  }
function downloadBackup() {
  if (candidates.length === 0) {
    alert("Nejsou načtená žádná data.");
    return;
  }

  const backup = {
    created_at: new Date().toISOString(),
    total_candidates: candidates.length,
    candidates: candidates,
  };

  const blob = new Blob(
    [JSON.stringify(backup, null, 2)],
    { type: "application/json" }
  );

  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");

  a.href = url;
  a.download = `lexapa-backup-${Date.now()}.json`;

  document.body.appendChild(a);
  a.click();
  a.remove();

  URL.revokeObjectURL(url);
}
  async function deleteCandidate(
    id: string,
    name: string,
    automatic = false
  ) {
    if (!supabase) return;

    if (!automatic && !window.confirm(
      `Opravdu chceš smazat registraci ${name}? Registrace i všechny fotografie budou trvale odstraněny.`
    )) return;

    const { data: files, error: listError } =
      await supabase.storage
        .from("fotky-hercu")
        .list(id);

    if (listError) {
      alert(
        "Nepodařilo se načíst fotografie: " +
          listError.message
      );
      return;
    }

    if (files && files.length > 0) {
      const paths = files.map(
        (file) => `${id}/${file.name}`
      );

      const { error: photoError } =
        await supabase.storage
          .from("fotky-hercu")
          .remove(paths);

      if (photoError) {
        alert(
          "Fotografie se nepodařilo smazat: " +
            photoError.message
        );
        return;
      }
    }

    const { error: deleteError } =
      await supabase
        .from("candidates")
        .delete()
        .eq("id", id);

    if (deleteError) {
      alert(
        "Registraci se nepodařilo smazat: " +
          deleteError.message
      );
      return;
    }

    setCandidates((current) =>
      current.filter(
        (candidate) => candidate.id !== id
      )
    );

    setSelectedCandidate(null);

    alert(
      `Registrace ${name} byla smazána včetně fotografií.`
    );
  }

  async function logout() {
    if (supabase) {
      await supabase.auth.signOut();
    }

    router.push("/prihlaseni");
  }

  function matchesRole(candidate: Candidate) {
    if (roleFilter === "Všichni") return true;

    const role = (candidate.role || "").trim().toLowerCase();
    if (["FE","EPI","Profesionální herec / herečka","Herec / herečka"].includes(roleFilter)) return role === roleFilter.toLowerCase();

    if (roleFilter === "Herci") {
      return (
        role.includes("herec") ||
        role.includes("herečka") ||
        role.includes("actor") || role === "fe" || role === "epi"
      );
    }

    if (roleFilter === "Komparz") {
      return (
        role.includes("komparz") ||
        role.includes("kompar")
      );
    }

    if (roleFilter === "Ostatní") {
      return (
        !role.includes("herec") &&
        !role.includes("herečka") &&
        !role.includes("actor") &&
        !role.includes("komparz") &&
        !role.includes("kompar") && role !== "fe" && role !== "epi"
      );
    }

    return true;
  }

  function matchesGender(candidate: Candidate) {
    if (genderFilter === "Všichni") return true;

    const gender = (candidate.gender || "")
      .trim()
      .toLowerCase();

    if (genderFilter === "Ženy") {
      return gender === "female";
    }

    if (genderFilter === "Muži") {
      return gender === "male";
    }

    return true;
  }

  function getGenderLabel(
    gender: string | null
  ) {
    const value = (gender || "")
      .trim()
      .toLowerCase();

    if (value === "female") {
      return "Žena / dívka";
    }

    if (value === "male") {
      return "Muž / chlapec";
    }

    return gender || "Neuvedeno";
  }

  function matchesAge(candidate: Candidate) {
    if (ageFilter === "Všichni") return true;

    const age = Number(candidate.age);

    if (Number.isNaN(age)) return false;

    if (ageFilter === "0–12") {
      return age >= 0 && age <= 12;
    }

    if (ageFilter === "13–17") {
      return age >= 13 && age <= 17;
    }

    if (ageFilter === "18–30") {
      return age >= 18 && age <= 30;
    }

    if (ageFilter === "31–50") {
      return age >= 31 && age <= 50;
    }

    if (ageFilter === "51+") {
      return age >= 51;
    }

    return true;
  }

  function resetFilters() {
    setSmart(""); setSmartQuery("");
    setRoleFilter("Všichni");
    setGenderFilter("Všichni");
    setAgeFilter("Všichni");
    setCountryFilter("");
    setRegionFilter("");
    setCityFilter("");
    setSearch("");
    setPhotoshootFilter("Všichni");
    setTransportFilter("Všichni");
    setMinHeight("");
    setMaxHeight("");
  }

  const cities =
    getCitiesForRegion(regionFilter);


  const norm = (v: unknown) => String(v ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase();
  const sq = norm(smartQuery);
  const ageRange = sq.match(/(?:vek\s*)?(\d{1,2})\s*(?:\/|-|–|az|do)\s*(\d{1,2})/);
  const exactAge = !ageRange && sq.match(/(?:vek\s*(\d{1,2})|(\d{1,2})\s*let)/);
  const sex = /\b(kluk|chlapec|muz|muze|chlap|male)\b/.test(sq) ? "male" : /\b(divka|holka|zena|zeny|female)\b/.test(sq) ? "female" : "";
  const hair = sq.match(/(hned|cern|blond|zrz|sed|bil|tmav|svetl)[a-z]*\s+vlas/);
  const eyes = sq.match(/(hned|modr|zelen|sed|orisk)[a-z]*\s+oc/);
  const height = sq.match(/(\d{3})\s*(?:-|–|\/|az)\s*(\d{3})\s*cm|(\d{3})\s*cm/);
  const smartRole = /\bepi\b|epizod/.test(sq) ? "EPI" : /\bfe\b|vyrazny komparz/.test(sq) ? "FE" : /profesionalni herec|profi herec/.test(sq) ? "Profesionální herec / herečka" : /\bkomparz\b/.test(sq) ? "Komparz" : "";
  const smartLabels = [ageRange && "Věk "+ageRange[1]+"–"+ageRange[2],exactAge && "Věk "+(exactAge[1]||exactAge[2]),sex && (sex==="male"?"Muž / chlapec":"Žena / dívka"),hair && "Vlasy: "+hair[0],eyes && "Oči: "+eyes[0],height && "Výška: "+height[0],smartRole].filter(Boolean);
  function matchesSmart(c: Candidate) {
    if (!sq) return true;
    if (!smartLabels.length) return false;
    if (ageRange && (c.age == null || c.age < Math.min(+ageRange[1],+ageRange[2]) || c.age > Math.max(+ageRange[1],+ageRange[2]))) return false;
    if (exactAge && c.age !== +(exactAge[1]||exactAge[2])) return false;
    if (sex && c.gender !== sex) return false;
    if (hair && !norm(c.hair_color).startsWith(hair[1])) return false;
    if (eyes && !norm(c.eye_color).startsWith(eyes[1])) return false;
    if (height) { const h = c.height_cm ?? c.height_centimetres; if (!h || (height[3] ? h !== +height[3] : h < +height[1] || h > +height[2])) return false; }
    if (smartRole && c.role !== smartRole) return false;
    return true;
  }

  const visibleCandidates = candidates
    .filter(matchesSmart)
    .filter(
      (candidate) =>
        (photoshootFilter === "Ano" || (candidate.status || "pending") === filter)
    )
    .filter((candidate) =>
      matchesRole(candidate)
    )
    .filter((candidate) =>
      matchesGender(candidate)
    )
    .filter((candidate) =>
      matchesAge(candidate)
    )
    .filter((candidate) => !countryFilter || (candidate.country || "Česká republika") === countryFilter)
    .filter(
      (candidate) =>
        !regionFilter ||
        candidate.kraj === regionFilter
    )
    .filter(
      (candidate) =>
        !cityFilter ||
        candidate.city === cityFilter
    )
    .filter((candidate) => {
      if (photoshootFilter === "Ano") return candidate.professional_photoshoot_interest === true;
      if (photoshootFilter === "Ne") return candidate.professional_photoshoot_interest === false;
      return true;
    })
    .filter((candidate) => {
      if (transportFilter === "Řidičák") return candidate.has_driving_license === true;
      if (transportFilter === "Vlastní auto") return candidate.has_own_car === true;
      return true;
    })
    .filter((candidate) => {
      const h = Number(candidate.height_cm ?? candidate.height_centimetres);
      if (minHeight && (!h || h < Number(minHeight))) return false;
      if (maxHeight && (!h || h > Number(maxHeight))) return false;
      return true;
    })
    .filter((candidate) => {
      const text = search.toLowerCase().trim();

      if (!text) return true;

      const name =
        `${candidate.first_name} ${candidate.last_name}`.toLowerCase();

      return (
        name.includes(text) ||
        (candidate.email || "")
          .toLowerCase()
          .includes(text) ||
        (candidate.city || "")
          .toLowerCase()
          .includes(text) ||
        (candidate.kraj || "")
          .toLowerCase()
          .includes(text)
      );
    });

  return (
    <main className="talentDashboard organizerDashboard">
      <div className="talentDashboardInner"><section className="talentHero"><div className="talentHeroFilm">🎞️</div><div className="talentHeroTitle"><strong>LE<span>X</span>APA</strong><b>CASTING</b><small>DATABÁZE TALENTŮ</small></div><div className="talentHeroCamera">🎥</div></section>
        <header
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            gap: 20,
            marginBottom: 35,
            flexWrap: "wrap",
          }}
        >
          <div>
            <div
              style={{
                fontSize: 13,
                letterSpacing: 3,
                color: "#999",
                marginBottom: 8,
              }}
            >
              LEXAPA CASTING
            </div>

            <h1
              style={{
                margin: 0,
                fontSize: 38,
              }}
            >
              Pořadatel
            </h1>

            <p
              style={{
                color: "#999",
                marginTop: 8,
              }}
            >
              Casting dashboard • správa talentů a projektů
            </p>
          </div>
<button
  onClick={() => router.push("/admin/projekty")}
  style={{
    background: "#fff", color: "#8a651b", border: "1px solid #d7bd7b",
    borderRadius: 8, padding: "12px 20px", fontWeight: 600, cursor: "pointer",
  }}
>
  🎬 Projekty
</button>
<a className="btn" href="/admin/fotoatelier">Rezervace fotoateliéru</a>
<button
  onClick={downloadBackup}
  style={{
    background: "#222",
    color: "#fff",
    border: "1px solid #555",
    borderRadius: 8,
    padding: "12px 20px",
    fontWeight: 600,
    cursor: "pointer",
  }}
>
  📦 Vytvořit zálohu
</button>
          <button
            onClick={logout}
            style={{
              background: "#fff",
              color: "#000",
              border: "none",
              borderRadius: 8,
              padding: "12px 20px",
              fontWeight: 600,
              cursor: "pointer",
            }}
          >
            Odhlásit se
          </button>
        </header>

        <div
          style={{
            display: "flex",
            gap: 10,
            flexWrap: "wrap",
            marginBottom: 20,
          }}
        >
          <button
            onClick={() => { setFilter("pending"); setPhotoshootFilter("Všichni"); }}
            style={filterButton(
              filter === "pending" && photoshootFilter !== "Ano"
            )}
          >
            ⏳ Čekající
          </button>

          <button
            onClick={() => { setFilter("approved"); setPhotoshootFilter("Všichni"); }}
            style={filterButton(
              filter === "approved" && photoshootFilter !== "Ano"
            )}
          >
            ✅ Schválené
          </button>

          <button
            onClick={() => { setFilter("rejected"); setPhotoshootFilter("Všichni"); }}
            style={filterButton(
              filter === "rejected" && photoshootFilter !== "Ano"
            )}
          >
            ❌ Zamítnuté
          </button>

        </div>

        <div style={{ marginBottom: 24, padding: 16, background: "#17120a", border: "2px solid #d5a94f", borderRadius: 14 }}>
          <div style={{ color: "#f4d28c", fontWeight: 800, fontSize: 17, marginBottom: 10 }}>
            📸 PROFESIONÁLNÍ PŘEFOCENÍ · 600 Kč
          </div>
          <button
            type="button"
            onClick={() => {
              setPhotoshootFilter(photoshootFilter === "Ano" ? "Všichni" : "Ano");
              setSearch("");
            }}
            style={{
              width: "100%",
              padding: "16px 20px",
              background: photoshootFilter === "Ano" ? "#f2cb70" : "#493411",
              color: photoshootFilter === "Ano" ? "#181000" : "#ffe3a0",
              border: "2px solid #f2cb70",
              borderRadius: 10,
              fontWeight: 800,
              fontSize: 17,
              cursor: "pointer",
            }}
          >
            {photoshootFilter === "Ano" ? "✓ Zobrazují se zájemci · Zpět na všechny" : "ZOBRAZIT ZÁJEMCE O PŘEFOCENÍ"} ({photoshootCount === null ? "Načítám" : photoshootCount})
          </button>
        </div>

        <section style={{background:"#17120a",border:"1px solid #d5a94f",borderRadius:12,padding:16,marginBottom:20}}>
          <h2 style={{marginTop:0,color:"#f4d28c"}}>LEXAPA SMART SEARCH</h2>
          <form onSubmit={e=>{e.preventDefault();setSmartQuery(smart.trim());setFilter("approved");setSelectedIds([]);}} style={{display:"flex",gap:8,flexWrap:"wrap"}}>
            <input aria-label="Castingové zadání" placeholder="Věk 14/17, kluk, hnědé vlasy" value={smart} onChange={e=>setSmart(e.target.value)} style={{...inputStyle,flex:1,minWidth:180}}/>
            <button type="submit" style={actionButton}>Vyhledat</button>
            <button type="button" style={actionButton} onClick={()=>{setSmart("");setSmartQuery("");}}>Vymazat</button>
          </form>
          <p style={{fontSize:13}}>Podporuje věk, pohlaví, barvu vlasů a očí, výšku v cm a kategorie EPI, FE, komparz a profi herec. Ostatní slova nejsou vyhodnocována. Nevyplněné barvy se nezapočítávají.</p>
          {smartQuery && <p>{smartLabels.length ? smartLabels.join(" · ") : "Zadání nebylo rozpoznáno."} · {visibleCandidates.length} výsledků</p>}
        </section>
        {photoshootCountError && <p role="alert" style={{color:"#ffaaaa",marginBottom:16}}>{photoshootCountError}</p>}

        <section
          style={{
            background: "#111",
            border: "1px solid #222",
            borderRadius: 12,
            padding: 20,
            marginBottom: 25,
          }}
        >
          <h2
            style={{
              marginTop: 0,
              fontSize: 20,
            }}
          >
            🔎 Filtry
          </h2>

          <div
            style={{
              display: "grid",
              gridTemplateColumns:
                "repeat(auto-fit, minmax(180px, 1fr))",
              gap: 12,
            }}
          >
            <input
              placeholder="Hledat..."
              value={search}
              onChange={(e) =>
                setSearch(e.target.value)
              }
              style={inputStyle}
            />

            <select
              value={roleFilter}
              onChange={(e) =>
                setRoleFilter(e.target.value)
              }
              style={inputStyle}
            >
              <option>Všichni</option>
              <option>Herci</option>
              <option>Herec / herečka</option>
              <option value="FE">FE – výrazný komparz</option>
              <option value="EPI">EPI – epizodní role</option>
              <option>Profesionální herec / herečka</option>
              <option>Komparz</option>
              <option>Ostatní</option>
            </select>

            <select
              value={genderFilter}
              onChange={(e) =>
                setGenderFilter(e.target.value)
              }
              style={inputStyle}
            >
              <option>Všichni</option>
              <option>Ženy</option>
              <option>Muži</option>
            </select>

            <select
              value={ageFilter}
              onChange={(e) =>
                setAgeFilter(e.target.value)
              }
              style={inputStyle}
            >
              <option>Všichni</option>
              <option>0–12</option>
              <option>13–17</option>
              <option>18–30</option>
              <option>31–50</option>
              <option>51+</option>
            </select>

            <select value={transportFilter} onChange={(e)=>setTransportFilter(e.target.value)} style={inputStyle}>
              <option>Všichni</option><option>Řidičák</option><option>Vlastní auto</option>
            </select>
            <input type="number" placeholder="Výška od (cm)" value={minHeight} onChange={(e)=>setMinHeight(e.target.value)} style={inputStyle} />
            <input type="number" placeholder="Výška do (cm)" value={maxHeight} onChange={(e)=>setMaxHeight(e.target.value)} style={inputStyle} />

            <select value={countryFilter} onChange={(e) => { setCountryFilter(e.target.value); setRegionFilter(""); setCityFilter(""); }} style={inputStyle}>
              <option value="">Všechny země</option>
              {europeanCountries.map((country) => <option key={country} value={country}>{country}</option>)}
            </select>

            <select
              value={regionFilter}
              onChange={(e) => {
                setRegionFilter(e.target.value);
                setCityFilter("");
              }}
              style={inputStyle}
            >
              <option value="">
                Všechny kraje
              </option>

              {regions.filter((region) => !countryFilter || (countryFilter === "Slovensko" ? region.includes("(Slovensko)") : countryFilter === "Česká republika" ? !region.includes("(Slovensko)") : false)).map((region) => (
                <option
                  key={region}
                  value={region}
                >
                  {region}
                </option>
              ))}
            </select>

            <select
              value={cityFilter}
              onChange={(e) =>
                setCityFilter(e.target.value)
              }
              disabled={!regionFilter}
              style={inputStyle}
            >
              <option value="">
                {regionFilter
                  ? "Všechna města"
                  : "Nejdříve vyber kraj"}
              </option>

              {cities.map((city) => (
                <option
                  key={city}
                  value={city}
                >
                  {city}
                </option>
              ))}
            </select>

            <button
              onClick={resetFilters}
              style={{
                background: "#222",
                color: "#fff",
                border: "1px solid #444",
                borderRadius: 7,
                padding: "12px",
                cursor: "pointer",
              }}
            >
              Resetovat filtry
            </button>
          </div>
        </section>

        {loading && (
          <div
            style={{
              padding: 40,
              textAlign: "center",
              background: "#111",
              borderRadius: 10,
            }}
          >
            Načítám registrace... {loadingStage}
          </div>
        )}

        {error && (
          <div
            style={{
              padding: 20,
              background: "#211",
              border: "1px solid #633",
              borderRadius: 10,
              color: "#faa",
              marginBottom: 20,
            }}
          >
            {error}
          </div>
        )}

        {!loading &&
          !error &&
          visibleCandidates.length === 0 && (
            <div
              style={{
                padding: 40,
                textAlign: "center",
                background: "#111",
                borderRadius: 10,
                color: "#888",
              }}
            >
              Žádné registrace v této kategorii.
            </div>
          )}

        {!loading && !error && (
          <div style={{display:"flex",gap:10,flexWrap:"wrap",marginBottom:20,alignItems:"center"}}>
            <strong>Zobrazeno: {visibleCandidates.length}</strong>
            <button type="button" style={actionButton} onClick={()=>setSelectedIds(visibleCandidates.map(c=>c.id))}>Vybrat všechny zobrazené</button>
          </div>
        )}

        {selectedIds.length > 0 && (
          <div
            style={{
              display: "flex",
              gap: 10,
              alignItems: "center",
              flexWrap: "wrap",
              padding: 15,
              marginBottom: 20,
              background: "#111",
              border: "1px solid #333",
              borderRadius: 10,
            }}
          >
            <strong>Vybráno: {selectedIds.length}</strong>
            <button type="button" onClick={openBulkSms} style={actionButton}>
              📱 Hromadná SMS
            </button>
            <button type="button" onClick={() => copyPhotoSms("phones")} style={actionButton}>
              Kopírovat vybraná čísla
            </button>
            <button type="button" onClick={() => copyPhotoSms("message")} style={actionButton}>
              Kopírovat text SMS – Přefocení
            </button>
            <button type="button" onClick={createProjectFromSelection} style={actionButton}>
              🎬 Vytvořit projekt / shortlist
            </button>
            <button type="button" onClick={() => setSelectedIds([])} style={actionButton}>
              Zrušit výběr
            </button>
          </div>
        )}

        <div
          style={{
            display: "grid",
            gridTemplateColumns:
              "repeat(auto-fill, minmax(280px, 1fr))",
            gap: 20,
          }}
        >
          {visibleCandidates.map((candidate) => (
            <div
              key={candidate.id}
              style={{
                background: "#111",
                border: "1px solid #222",
                borderRadius: 12,
                overflow: "hidden",
              }}
            >
              {candidate.photos &&
              candidate.photos.length > 0 ? (
                <img
                  src={candidate.photos[0]}
                  alt={`${candidate.first_name} ${candidate.last_name}`}
                  loading="lazy"
                  decoding="async"
                  onError={(event) => {
                    const original =
                      candidate.photoOriginals?.[0];
                    if (
                      original &&
                      event.currentTarget.src !== original
                    ) {
                      event.currentTarget.src = original;
                    }
                  }}
                  style={{
                    width: "100%",
                    height: 300,
                    objectFit: "cover",
                    display: "block",
                  }}
                />
              ) : (
                <div
                  style={{
                    height: 300,
                    background: "#181818",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    color: "#8c7a55",
                  }}
                >
                  Žádná fotografie
                </div>
              )}

              <div style={{ padding: 20 }}>
                <label
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 8,
                    marginBottom: 12,
                    cursor: "pointer",
                  }}
                >
                  <input
                    type="checkbox"
                    checked={selectedIds.includes(candidate.id)}
                    onChange={(e) =>
                      setSelectedIds((current) =>
                        e.target.checked
                          ? Array.from(new Set([...current, candidate.id]))
                          : current.filter((id) => id !== candidate.id)
                      )
                    }
                  />
                  Vybrat talent
                </label>

                <h2
                  style={{
                    margin: "0 0 8px",
                  }}
                >
                  {candidate.first_name}{" "}
                  {candidate.last_name}
                </h2>

                <div style={mutedStyle}>
                  {candidate.age} let
                </div>

                <div style={mutedStyle}>🌍 {candidate.country || "Česká republika"}</div>
                {candidate.kraj && (
                  <div style={mutedStyle}>
                    📍 {candidate.kraj}
                  </div>
                )}

                {candidate.city && (
                  <div style={mutedStyle}>
                    🏙️ {candidate.city}
                  </div>
                )}

                <div
                  style={{
                    ...mutedStyle,
                    marginBottom: 15,
                  }}
                >
                  🎬 {candidate.role}
                </div>

                <button
                  onClick={() => {
                    setEditingCandidate(candidate);
                    setEditFiles([]);
                    setReplacePhotos(false);
                  }}
                  style={{ width: "100%", padding: 10, marginBottom: 8, borderRadius: 7, cursor: "pointer", background: "#272727", color: "#fff", border: "1px solid #555" }}
                >
                  ✏️ Upravit profil
                </button>
                <button
                  onClick={() => {
                    setSelectedCandidate(candidate);
                    loadInternal(candidate.id);
                  }}
                  style={{
                    width: "100%",
                    background: "#fff",
                    color: "#000",
                    border: "none",
                    borderRadius: 7,
                    padding: "12px",
                    fontWeight: 600,
                    cursor: "pointer",
                  }}
                >
                  Zobrazit profil
                </button>
              </div>
            </div>
          ))}
        </div>

        {editingCandidate && (
          <div onClick={() => !savingEdit && setEditingCandidate(null)} style={{ position: "fixed", inset: 0, zIndex: 2000, background: "rgba(0,0,0,.8)", display: "flex", justifyContent: "center", alignItems: "center", padding: 16 }}>
            <div onClick={e => e.stopPropagation()} style={{ background: "#161616", color: "#fff", padding: 24, borderRadius: 12, maxWidth: 560, width: "100%", maxHeight: "90vh", overflowY: "auto" }}>
              <h2>✏️ Upravit profil</h2>
              <p>Profil a jeho historie zůstanou zachované.</p>
              {([
                ["first_name", "Jméno"], ["last_name", "Příjmení"], ["phone", "Telefon"], ["email", "E-mail"], ["city", "Město"], ["kraj", "Kraj"], ["height_cm", "Výška (cm)"], ["hair_color", "Barva vlasů"], ["eye_color", "Barva očí"], ["showreel_url", "Odkaz na showreel"]
              ] as const).map(([field, label]) => (
                <label key={field} style={{ display: "block", marginBottom: 12 }}>
                  {label}
                  <input value={editingCandidate[field] ?? ""} onChange={e => setEditingCandidate(c => c ? { ...c, [field]: field === "height_cm" ? (e.target.value ? Number(e.target.value) : null) : e.target.value } : c)} style={{ display: "block", width: "100%", boxSizing: "border-box", padding: 10, marginTop: 4, borderRadius: 6 }} />
                </label>
              ))}
              <label style={{ display: "block", marginBottom: 12 }}>Role / typ
                <select value={editingCandidate.role || ""} onChange={e => setEditingCandidate(c => c ? {...c, role:e.target.value} : c)} style={{display:"block",width:"100%",padding:10,marginTop:4}}>
                  {Array.from(new Set([editingCandidate.role || "", "Komparz", "FE", "EPI", "Herec / herečka", "Profesionální herec / herečka", "Statista", "Model / modelka", "Kaskadér", "Filmový štáb", "Jiné"])).map(v => <option key={v} value={v}>{v === "FE" ? "FE – výrazný komparz" : v === "EPI" ? "EPI – epizodní role" : v}</option>)}
                </select>
              </label>
              <label style={{ display: "block", marginBottom: 12 }}>
                Přidat nové fotografie
                <input type="file" accept="image/*" multiple onChange={e => setEditFiles(Array.from(e.target.files || []))} style={{ display: "block", marginTop: 8 }} />
              </label>
              <label style={{ display: "block", marginBottom: 16 }}>
                <input type="checkbox" checked={replacePhotos} onChange={e => setReplacePhotos(e.target.checked)} /> Nahradit původní fotografie novými (staré soubory zůstanou v úložišti)
              </label>
              <div style={{ display: "flex", gap: 10 }}>
                <button disabled={savingEdit} onClick={() => setEditingCandidate(null)} style={{ padding: 12 }}>Zrušit</button>
                <button disabled={savingEdit || (replacePhotos && editFiles.length === 0)} onClick={saveCandidateEdit} style={{ padding: 12, background: "#fff", color: "#000", fontWeight: 700 }}>{savingEdit ? "Ukládám…" : "Uložit změny"}</button>
              </div>
            </div>
          </div>
        )}
        {selectedCandidate && (
          <div
            onClick={() =>
              setSelectedCandidate(null)
            }
            style={{
              position: "fixed",
              inset: 0,
              background: "rgba(47,36,18,0.62)",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              padding: 20,
              zIndex: 1000,
              overflowY: "auto",
            }}
          >
            <div
              onClick={(e) =>
                e.stopPropagation()
              }
              style={{
                width: "100%",
                maxWidth: 850,
                background: "#111",
                border: "1px solid #333",
                borderRadius: 12,
                padding: 25,
                maxHeight: "90vh",
                overflowY: "auto",
              }}
            >
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  gap: 20,
                  marginBottom: 20,
                }}
              >
                <h2
                  style={{
                    margin: 0,
                    fontSize: 28,
                  }}
                >
                  {selectedCandidate.first_name}{" "}
                  {selectedCandidate.last_name}
                </h2>

                <button
                  onClick={() => {
                    setEditingCandidate(selectedCandidate);
                    setEditFiles([]);
                    setReplacePhotos(false);
                  }}
                  style={{ background: "#d7b36a", color: "#111", border: "none", borderRadius: 6, padding: "10px 12px", fontWeight: 700, cursor: "pointer" }}
                >
                  ✏️ Upravit
                </button>
                <button
                  onClick={() =>
                    setSelectedCandidate(null)
                  }
                  style={{
                    background: "transparent",
                    color: "#fff",
                    border: "1px solid #444",
                    borderRadius: 6,
                    padding: "7px 12px",
                    fontSize: 20,
                    cursor: "pointer",
                  }}
                >
                  ×
                </button>
              </div>

              {selectedCandidate.photos &&
                selectedCandidate.photos.length > 0 && (
                  <div
                    style={{
                      display: "grid",
                      gridTemplateColumns:
                        "repeat(auto-fill, minmax(180px, 1fr))",
                      gap: 12,
                      marginBottom: 25,
                    }}
                  >
                    {selectedCandidate.photos.map(
                      (photo, index) => (
                        <img
                          key={index}
                          src={
                            selectedCandidate.photoOriginals?.[index] ||
                            photo
                          }
                          alt={`Fotografie ${index + 1}`}
                          loading={index < 2 ? "eager" : "lazy"}
                          decoding="async"
                          onError={(event) => {
                            const fallback = photo;
                            if (
                              fallback &&
                              event.currentTarget.src !== fallback
                            ) {
                              event.currentTarget.src = fallback;
                            }
                          }}
                          style={{
                            width: "100%",
                            height: 220,
                            objectFit: "cover",
                            borderRadius: 8,
                          }}
                        />
                      )
                    )}
                  </div>
                )}

              <div
                style={{
                  display: "grid",
                  gridTemplateColumns:
                    "repeat(auto-fit, minmax(220px, 1fr))",
                  gap: 12,
                  marginBottom: 25,
                }}
              >
                <Info
                  label="Věk"
                  value={`${selectedCandidate.age} let`}
                />

                <Info
                  label="Kraj"
                  value={selectedCandidate.kraj}
                />

                <Info
                  label="Město"
                  value={selectedCandidate.city}
                />

                <Info
                  label="Telefon"
                  value={selectedCandidate.phone}
                />

                <Info
                  label="E-mail"
                  value={selectedCandidate.email}
                />

                <Info
                  label="Role"
                  value={selectedCandidate.role}
                />

                <Info
                  label="Pohlaví"
                  value={getGenderLabel(
                    selectedCandidate.gender
                  )}
                />

                <Info
                  label="Výška"
                  value={
                    selectedCandidate.height_cm
                      ? `${selectedCandidate.height_cm} cm`
                      : selectedCandidate.height_centimetres
                      ? `${selectedCandidate.height_centimetres} cm`
                      : null
                  }
                />

                <Info
                  label="Zkušenosti"
                  value={
                    selectedCandidate.experience
                  }
                />

                <Info
                  label="Dostupnost"
                  value={
                    selectedCandidate.availability
                  }
                />

                <Info
                  label="Zájem o profesionální přefocení za 600 Kč"
                  value={
                    selectedCandidate.professional_photoshoot_interest === true
                      ? "Ano"
                      : selectedCandidate.professional_photoshoot_interest === false
                        ? "Ne"
                        : "Neuvedeno"
                  }
                />

                <Info label="Řidičský průkaz" value={selectedCandidate.has_driving_license ? "Ano" : "Ne"} />
                <Info label="Vlastní auto" value={selectedCandidate.has_own_car ? "Ano" : "Ne"} />
                {selectedCandidate.showreel_url && /^https:\/\//i.test(selectedCandidate.showreel_url) && <a href={selectedCandidate.showreel_url} target="_blank" rel="noopener noreferrer" style={{color:"#fff",textDecoration:"underline"}}>▶ Otevřít herecký showreel</a>}
                <Info label="Barva vlasů" value={selectedCandidate.hair_color} />
                <Info label="Barva očí" value={selectedCandidate.eye_color} />
                <Info label="Konfekční velikost" value={selectedCandidate.clothing_size} />
                <Info label="Velikost kalhot" value={selectedCandidate.trouser_size} />
                <Info label="Obvod hlavy" value={selectedCandidate.head_cm ? `${selectedCandidate.head_cm} cm` : null} />
                <Info label="Jazyky" value={selectedCandidate.languages} />
                <Info label="Dovednosti" value={selectedCandidate.skills} />

                <Info
                  label="Stav"
                  value={
                    selectedCandidate.status === "approved" ? "Schváleno (approved)" : selectedCandidate.status === "pending" ? "Čeká na schválení (pending)" : selectedCandidate.status === "rejected" ? "Zamítnuto (rejected)" : selectedCandidate.status || "Neuvedeno"
                  }
                />
              </div>

              <section style={{ background:"#181818", padding:15, borderRadius:8, marginBottom:18 }}>
                <h3 style={{marginTop:0}}>Historie projektů</h3>
                {candidateHistory.length === 0 ? <div style={{color:"#999"}}>Zatím bez projektu.</div> :
                  candidateHistory.map((h,i)=><div key={i} style={{padding:"7px 0",borderBottom:"1px solid #292929"}}>
                    <strong>{h.casting_projects?.name || "Projekt"}</strong> {h.casting_projects?.filming_date ? `• ${h.casting_projects.filming_date}` : ""}<br/>
                    <span style={{color:"#aaa"}}>{h.casting_status} • {h.attendance_status}</span>
                  </div>)}
              </section>

              <section style={{ background:"#181818", padding:15, borderRadius:8, marginBottom:18 }}>
                <h3 style={{marginTop:0}}>Interní údaje LEXAPA CASTING</h3>
                <div style={{display:"flex",gap:10,flexWrap:"wrap",marginBottom:12}}>
                  <button type="button" style={actionButton} onClick={() => saveInternal(selectedCandidate.id,{favorite:!internalData.favorite})}>{internalData.favorite ? "⭐ Oblíbený" : "☆ Přidat do oblíbených"}</button>
                  <button type="button" style={actionButton} onClick={() => saveInternal(selectedCandidate.id,{verified:!internalData.verified})}>{internalData.verified ? "✅ Ověřený talent" : "Označit jako ověřený"}</button>
                </div>
                <select value={internalData.photo_status} onChange={e=>saveInternal(selectedCandidate.id,{photo_status:e.target.value})} style={{...inputStyle,marginBottom:12}}>
                  <option value="">Stav fotografií</option><option value="professional">Profesionální</option><option value="standard">Běžné</option><option value="needs_update">Potřebuje nové fotografie</option>
                </select>
                <textarea value={internalData.internal_note} onChange={e=>setInternalData({...internalData,internal_note:e.target.value})} onBlur={()=>saveInternal(selectedCandidate.id,{internal_note:internalData.internal_note})} placeholder="Interní poznámka – kandidát ani produkce ji neuvidí" style={{...inputStyle,minHeight:90}} />
              </section>

              <div
                style={{
                  display: "flex",
                  gap: 10,
                  flexWrap: "wrap",
                }}
              >
                <button
                  onClick={() =>
                    changeStatus(
                      selectedCandidate.id,
                      "approved"
                    )
                  }
                  style={{
                    ...actionButton,
                    background: "#fff",
                    color: "#000",
                  }}
                >
                  ✅ Schválit
                </button>

                <button
                  onClick={() =>
                    changeStatus(
                      selectedCandidate.id,
                      "rejected"
                    )
                  }
                  style={{
                    ...actionButton,
                    background: "#222",
                    color: "#fff",
                  }}
                >
                  ❌ Zamítnout
                </button>

                <button
                  onClick={() =>
                    deleteCandidate(
                      selectedCandidate.id,
                      `${selectedCandidate.first_name} ${selectedCandidate.last_name}`
                    )
                  }
                  style={{
                    ...actionButton,
                    background: "#000",
                    color: "#fff",
                    border: "1px solid #555",
                  }}
                >
                  🗑️ Smazat registraci
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </main>
  );
}

const statCard: React.CSSProperties = { background:"linear-gradient(145deg,#ffffff,#fbf5e8)", border:"1px solid #dcc58d", boxShadow:"0 8px 24px rgba(115,82,20,.08)", borderRadius:14, padding:"18px 20px", display:"flex", flexDirection:"column", gap:8 };
const statLabel: React.CSSProperties = { color:"#a77a22", fontSize:11, letterSpacing:1.4, fontWeight:700 };
const statValue: React.CSSProperties = { fontSize:28, lineHeight:1 };

const inputStyle: React.CSSProperties = {
  width: "100%",
  boxSizing: "border-box",
  padding: "13px 15px",
  background: "#181818",
  color: "#fff",
  border: "1px solid #333",
  borderRadius: 7,
  fontSize: 15,
};

const mutedStyle: React.CSSProperties = {
  color: "#999",
  marginBottom: 6,
};

const actionButton: React.CSSProperties = {
  border: "none",
  borderRadius: 7,
  padding: "12px 16px",
  fontWeight: 600,
  cursor: "pointer",
};

function filterButton(
  active: boolean
): React.CSSProperties {
  return {
    background: active ? "#fff" : "#111",
    color: active ? "#000" : "#fff",
    border: "1px solid #333",
    borderRadius: 7,
    padding: "11px 16px",
    fontWeight: 600,
    cursor: "pointer",
  };
}

function Info({
  label,
  value,
}: {
  label: string;
  value: string | number | null | undefined;
}) {
  return (
    <div
      style={{
        background: "#181818",
        borderRadius: 8,
        padding: 15,
      }}
    >
      <div
        style={{
          fontSize: 11,
          color: "#8c7a55",
          textTransform: "uppercase",
          letterSpacing: 1,
          marginBottom: 6,
        }}
      >
        {label}
      </div>

      <div
        style={{
          fontSize: 16,
          color: "#fff",
          wordBreak: "break-word",
        }}
      >
        {value || "Neuvedeno"}
      </div>
    </div>
  );
}
