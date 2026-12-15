-- El avatar y el banner se suben ahora como archivo original intacto (sin
-- recortar ni recomprimir) y el encuadre se aplica con CSS. Damos margen al
-- bucket de avatares para fotos originales de cámara (hasta 15 MB) sin tocar
-- el límite de los estados, que ya es de 50 MB.
update storage.buckets
set file_size_limit = 15728640
where id = 'avatars';
