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
    return (
      <div className="flex flex-col gap-1.5 mt-1">
        <div className="flex items-center justify-between gap-2">
          <label className="text-[11px] font-medium text-muted-foreground">Ou cole a URL da imagem:</label>
          {pending && (
            <span className="text-[10px] font-semibold text-amber-600 dark:text-amber-400">
              Será enviada ao salvar
            </span>
          )}
        </div>
        <input
          type="text"
          value={pending ? "" : profile[field] || ""}
          onChange={(e) => setProfile({ ...profile, [field]: normalizeFullUrlInput(e.target.value) })}
          placeholder={pending ? "Nova imagem selecionada (clique em Salvar)" : fallbackPlaceholder}
          className="w-full text-xs h-8 px-2 rounded-md border border-border/50 bg-background focus:outline-none focus:ring-1 focus:ring-primary"
        />
      </div>
    );
  };

  return (
    <div className="flex flex-col p-5 border border-border/50 bg-card rounded-2xl w-full max-w-400 mx-auto shadow-sm">
      {children}
      <div className="flex items-center gap-2 mb-4">
        <h3 className="font-semibold text-foreground text-sm">
          Imagens Globais da Marca
        </h3>
      </div>

      <div className="flex flex-col animate-in fade-in slide-in-from-top-2 duration-200">
        <p className="text-xs text-muted-foreground mb-4">
          Defina seu Avatar, Banner e Logomarca. Eles podem ser exibidos no seu Link na Bio ou Site Profissional dependendo do layout escolhido.
        </p>
        <div className="flex flex-col xl:flex-row gap-6">
          {/* Avatar */}
          <div className="flex flex-col gap-3 flex-1 border border-border/50 p-4 rounded-lg bg-muted/20">
            <div className="flex items-center gap-4">
              <div className="h-16 w-16 rounded-2xl bg-muted border-2 border-dashed border-border flex items-center justify-center relative overflow-hidden group cursor-pointer hover:bg-muted/80 transition-colors shrink-0">
                {profile.image ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={profile.image} alt="Avatar" className="w-full h-full object-cover" />
                ) : (
                  <Camera className="h-5 w-5 text-muted-foreground/50 group-hover:text-primary transition-colors" />
                )}
                {processingField === "image" && (
                  <div className="absolute inset-0 bg-black/40 flex items-center justify-center rounded-2xl z-20">
                    <LoaderLines className="w-6 h-6 text-white animate-spin" />
                  </div>
                )}
                <input type="file" accept="image/png, image/jpeg" className="absolute inset-0 opacity-0 cursor-pointer w-full h-full z-10" onChange={(e) => handleLocalImageSelect(e, "image", 500)} disabled={processingField === "image"} />
              </div>
              <div className="flex flex-col">
                <p className="font-medium text-xs text-foreground">Avatar (Perfil)</p>
                <label className="text-[11px] font-semibold text-primary hover:underline w-fit cursor-pointer mt-1">
                  Fazer upload
                  <input type="file" accept="image/png, image/jpeg" className="hidden" onChange={(e) => handleLocalImageSelect(e, "image", 500)} />
                </label>
                {profile.image && (
                  <button type="button" onClick={() => setProfile({ ...profile, image: "" })} className="text-[11px] font-semibold text-destructive hover:underline w-fit mt-1">
                    Remover
                  </button>
                )}
              </div>
            </div>
            {renderUrlInput("image")}
          </div>

          {/* Banner */}
          <div className="flex flex-col gap-3 flex-1 border border-border/50 p-4 rounded-lg bg-muted/20">
            <div className="flex items-center gap-4">
              <div className="h-16 w-24 rounded-md bg-muted border-2 border-dashed border-border flex items-center justify-center relative overflow-hidden group cursor-pointer hover:bg-muted/80 transition-colors shrink-0">
                {profile.bannerImage ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={profile.bannerImage} alt="Banner" className="w-full h-full object-cover" />
                ) : (
                  <ImageIcon className="h-5 w-5 text-muted-foreground/50 group-hover:text-primary transition-colors" />
                )}
                {processingField === "bannerImage" && (
                  <div className="absolute inset-0 bg-black/40 flex items-center justify-center rounded-2xl z-20">
                    <LoaderLines className="w-6 h-6 text-white animate-spin" />
                  </div>
                )}
                <input type="file" accept="image/png, image/jpeg" className="absolute inset-0 opacity-0 cursor-pointer w-full h-full z-10" onChange={(e) => handleLocalImageSelect(e, "bannerImage", 1200)} disabled={processingField === "bannerImage"} />
              </div>
              <div className="flex flex-col">
                <p className="font-medium text-xs text-foreground">Imagem de Capa (Banner)</p>
                <label className="text-[11px] font-semibold text-primary hover:underline w-fit cursor-pointer mt-1">
                  Fazer upload
                  <input type="file" accept="image/png, image/jpeg" className="hidden" onChange={(e) => handleLocalImageSelect(e, "bannerImage", 1200)} />
                </label>
                {profile.bannerImage && (
                  <button type="button" onClick={() => setProfile({ ...profile, bannerImage: "" })} className="text-[11px] font-semibold text-destructive hover:underline w-fit mt-1">
                    Remover
                  </button>
                )}
              </div>
            </div>
            {renderUrlInput("bannerImage")}
          </div>

          {/* Logo */}
          <div className="flex flex-col gap-3 flex-1 border border-border/50 p-4 rounded-lg bg-muted/20">
            <div className="flex items-center gap-4">
              <div className="h-16 w-16 rounded-md bg-muted border-2 border-dashed border-border flex items-center justify-center relative overflow-hidden group cursor-pointer hover:bg-muted/80 transition-colors shrink-0">
                {profile.logo ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={profile.logo} alt="Logo" className="w-full h-full object-contain" />
                ) : (
                  <ImageIcon className="h-5 w-5 text-muted-foreground/50 group-hover:text-primary transition-colors" />
                )}
                {processingField === "logo" && (
                  <div className="absolute inset-0 bg-black/40 flex items-center justify-center rounded-md z-20">
                    <LoaderLines className="w-6 h-6 text-white animate-spin" />
                  </div>
                )}
                <input type="file" accept="image/png, image/jpeg" className="absolute inset-0 opacity-0 cursor-pointer w-full h-full z-10" onChange={(e) => handleLocalImageSelect(e, "logo", 500)} disabled={processingField === "logo"} />
              </div>
              <div className="flex flex-col">
                <p className="font-medium text-xs text-foreground">Logomarca</p>
                <label className="text-[11px] font-semibold text-primary hover:underline w-fit cursor-pointer mt-1">
                  Fazer upload
                  <input type="file" accept="image/png, image/jpeg" className="hidden" onChange={(e) => handleLocalImageSelect(e, "logo", 500)} />
                </label>
                {profile.logo && (
                  <button type="button" onClick={() => setProfile({ ...profile, logo: "" })} className="text-[11px] font-semibold text-destructive hover:underline w-fit mt-1">
                    Remover
                  </button>
                )}
              </div>
            </div>
            {renderUrlInput("logo")}
          </div>
        </div>
      </div>
    </div>
  );
}
