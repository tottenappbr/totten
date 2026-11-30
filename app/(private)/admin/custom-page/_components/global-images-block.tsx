"use client";

import { useState } from "react";
import { Camera, Image as ImageIcon, LoaderLines } from "@boxicons/react";
import { toast } from "sonner";
import { compressImage } from "@/lib/image-utils";
import { isPendingDataUrl, normalizeFullUrlInput } from "@/lib/custom-page-utils";

interface GlobalImagesBlockProps {
  profile: any;
  setProfile: (profile: any) => void;
  children?: React.ReactNode;
}

export function GlobalImagesBlock({ profile, setProfile, children }: GlobalImagesBlockProps) {
  const [processingField, setProcessingField] = useState<"image" | "bannerImage" | "logo" | null>(null);
  const [showUrlField, setShowUrlField] = useState<Record<"image" | "bannerImage" | "logo", boolean>>({
    image: false,
    bannerImage: false,
    logo: false,
  });

  const handleLocalImageSelect = async (
    e: React.ChangeEvent<HTMLInputElement>,
    field: "image" | "bannerImage" | "logo",
    maxWidth: number,
  ) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    setProcessingField(field);
    try {
      const compressedBase64 = await compressImage(file, maxWidth);
      setProfile({ ...profile, [field]: compressedBase64 });
    } catch (error) {
      console.error(`Erro ao processar imagem (${field}):`, error);
      toast.error("Erro inesperado ao processar imagem.");
    } finally {
      setProcessingField(null);
    }
  };

  const renderUrlInput = (field: "image" | "bannerImage" | "logo", fallbackPlaceholder = "https://...") => {
    const pending = isPendingDataUrl(profile[field]);
    const isExpanded = showUrlField[field];

    return (
      <div className="flex flex-col gap-1.5 mt-1">
        {pending && (
          <span className="text-xs font-semibold text-amber-600 dark:text-amber-400">
            Foto selecionada — será enviada ao clicar em Salvar
          </span>
        )}
        <button
          type="button"
          onClick={() => setShowUrlField((prev) => ({ ...prev, [field]: !prev[field] }))}
          className="text-xs text-muted-foreground hover:text-foreground underline-offset-2 hover:underline w-fit text-left cursor-pointer"
        >
          {isExpanded ? "Ocultar campo de link" : "Usar link da internet (avançado)"}
        </button>
        {isExpanded && (
          <input
            type="text"
            value={pending ? "" : profile[field] || ""}
            onChange={(e) => setProfile({ ...profile, [field]: normalizeFullUrlInput(e.target.value) })}
            placeholder={pending ? "Nova imagem selecionada (clique em Salvar)" : fallbackPlaceholder}
            className="w-full text-xs h-9 px-2.5 rounded-lg border border-border/50 bg-background focus:outline-none focus:ring-1 focus:ring-primary"
          />
        )}
      </div>
    );
  };

  return (
    <div className="flex flex-col p-5 border border-border/50 bg-card rounded-2xl w-full max-w-400 mx-auto shadow-sm">
      {children}
      <div className="flex items-center gap-2 mb-2">
        <h3 className="font-semibold text-foreground text-base">
          Imagens Globais da Marca
        </h3>
      </div>

      <div className="flex flex-col animate-in fade-in slide-in-from-top-2 duration-200">
        <p className="text-xs text-muted-foreground mb-4 leading-relaxed">
          Envie pelo menos <strong>1 foto</strong> (Foto de Perfil ou Logomarca) para liberar as outras abas. As imagens só são enviadas quando você clicar em <strong>Salvar</strong>.
        </p>
        <div className="flex flex-col xl:flex-row gap-6">
          {/* Avatar */}
          <div className="flex flex-col gap-3 flex-1 border border-border/50 p-4 rounded-xl bg-muted/20">
            <div className="flex items-center gap-4">
              <div className="h-16 w-16 rounded-2xl bg-muted border-2 border-dashed border-border flex items-center justify-center relative overflow-hidden group cursor-pointer hover:bg-muted/80 transition-colors shrink-0">
                {profile.image ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={profile.image} alt="Foto de perfil" className="w-full h-full object-cover" />
                ) : (
                  <Camera className="h-5 w-5 text-muted-foreground/50 group-hover:text-primary transition-colors" />
                )}
                {processingField === "image" && (
                  <div className="absolute inset-0 bg-black/40 flex items-center justify-center rounded-2xl z-20">
                    <LoaderLines className="w-6 h-6 text-white animate-spin" />
                  </div>
                )}
                <input type="file" accept="image/png, image/jpeg" aria-label="Escolher foto de perfil" className="absolute inset-0 opacity-0 cursor-pointer w-full h-full z-10" onChange={(e) => handleLocalImageSelect(e, "image", 500)} disabled={processingField === "image"} />
              </div>
              <div className="flex flex-col gap-1.5 min-w-0">
                <div>
                  <p className="font-semibold text-xs text-foreground">Foto de Perfil (Avatar)</p>
                  <p className="text-xs text-muted-foreground">Aparece em destaque no topo do Link na Bio.</p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <label className="inline-flex items-center justify-center h-9 px-3 rounded-lg bg-primary/10 text-primary hover:bg-primary/15 text-xs font-semibold cursor-pointer transition-colors">
                    {profile.image ? "Trocar foto" : "Escolher foto"}
                    <input type="file" accept="image/png, image/jpeg" className="hidden" onChange={(e) => handleLocalImageSelect(e, "image", 500)} />
                  </label>
                  {profile.image && (
                    <button type="button" onClick={() => setProfile({ ...profile, image: "" })} className="h-9 px-2 text-xs font-semibold text-destructive hover:underline cursor-pointer">
                      Remover
                    </button>
                  )}
                </div>
              </div>
            </div>
            {renderUrlInput("image")}
          </div>

          {/* Banner */}
          <div className="flex flex-col gap-3 flex-1 border border-border/50 p-4 rounded-xl bg-muted/20">
            <div className="flex items-center gap-4">
              <div className="h-16 w-24 rounded-md bg-muted border-2 border-dashed border-border flex items-center justify-center relative overflow-hidden group cursor-pointer hover:bg-muted/80 transition-colors shrink-0">
                {profile.bannerImage ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={profile.bannerImage} alt="Imagem de capa" className="w-full h-full object-cover" />
                ) : (
                  <ImageIcon className="h-5 w-5 text-muted-foreground/50 group-hover:text-primary transition-colors" />
                )}
                {processingField === "bannerImage" && (
                  <div className="absolute inset-0 bg-black/40 flex items-center justify-center rounded-2xl z-20">
                    <LoaderLines className="w-6 h-6 text-white animate-spin" />
                  </div>
                )}
                <input type="file" accept="image/png, image/jpeg" aria-label="Escolher imagem de capa" className="absolute inset-0 opacity-0 cursor-pointer w-full h-full z-10" onChange={(e) => handleLocalImageSelect(e, "bannerImage", 1200)} disabled={processingField === "bannerImage"} />
              </div>
              <div className="flex flex-col gap-1.5 min-w-0">
                <div>
                  <p className="font-semibold text-xs text-foreground">Imagem de Capa (Opcional)</p>
                  <p className="text-xs text-muted-foreground">Fundo do topo do Link na Bio e opção de capa do Site.</p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <label className="inline-flex items-center justify-center h-9 px-3 rounded-lg bg-primary/10 text-primary hover:bg-primary/15 text-xs font-semibold cursor-pointer transition-colors">
                    {profile.bannerImage ? "Trocar foto" : "Escolher foto"}
                    <input type="file" accept="image/png, image/jpeg" className="hidden" onChange={(e) => handleLocalImageSelect(e, "bannerImage", 1200)} />
                  </label>
                  {profile.bannerImage && (
                    <button type="button" onClick={() => setProfile({ ...profile, bannerImage: "" })} className="h-9 px-2 text-xs font-semibold text-destructive hover:underline cursor-pointer">
                      Remover
                    </button>
                  )}
                </div>
              </div>
            </div>
            {renderUrlInput("bannerImage")}
          </div>

          {/* Logo */}
          <div className="flex flex-col gap-3 flex-1 border border-border/50 p-4 rounded-xl bg-muted/20">
            <div className="flex items-center gap-4">
              <div className="h-16 w-16 rounded-md bg-muted border-2 border-dashed border-border flex items-center justify-center relative overflow-hidden group cursor-pointer hover:bg-muted/80 transition-colors shrink-0">
                {profile.logo ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={profile.logo} alt="Logomarca" className="w-full h-full object-contain" />
                ) : (
                  <ImageIcon className="h-5 w-5 text-muted-foreground/50 group-hover:text-primary transition-colors" />
                )}
                {processingField === "logo" && (
                  <div className="absolute inset-0 bg-black/40 flex items-center justify-center rounded-md z-20">
                    <LoaderLines className="w-6 h-6 text-white animate-spin" />
                  </div>
                )}
                <input type="file" accept="image/png, image/jpeg" aria-label="Escolher logomarca" className="absolute inset-0 opacity-0 cursor-pointer w-full h-full z-10" onChange={(e) => handleLocalImageSelect(e, "logo", 500)} disabled={processingField === "logo"} />
              </div>
              <div className="flex flex-col gap-1.5 min-w-0">
                <div>
                  <p className="font-semibold text-xs text-foreground">Logomarca</p>
                  <p className="text-xs text-muted-foreground">Marca do seu negócio na agenda e nos cabeçalhos.</p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <label className="inline-flex items-center justify-center h-9 px-3 rounded-lg bg-primary/10 text-primary hover:bg-primary/15 text-xs font-semibold cursor-pointer transition-colors">
                    {profile.logo ? "Trocar foto" : "Escolher foto"}
                    <input type="file" accept="image/png, image/jpeg" className="hidden" onChange={(e) => handleLocalImageSelect(e, "logo", 500)} />
                  </label>
                  {profile.logo && (
                    <button type="button" onClick={() => setProfile({ ...profile, logo: "" })} className="h-9 px-2 text-xs font-semibold text-destructive hover:underline cursor-pointer">
                      Remover
                    </button>
                  )}
                </div>
              </div>
            </div>
            {renderUrlInput("logo")}
          </div>
        </div>
      </div>
    </div>
  );
}
