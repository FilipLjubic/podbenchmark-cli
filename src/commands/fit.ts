import { Effect, Option } from "effect";
import { Argument, Command, Flag } from "effect/cli";
import { PUBLIC_TOOLS } from "shared/public-api/tools";
import { parseInput } from "../input";
import { money } from "../render/money";
import { renderTable } from "../render/table";
import { present, withSession } from "../session";

const tool=PUBLIC_TOOLS.check_design_fit;
const text=(name:string, label:string)=>Flag.String(name).pipe(Flag.withDescription(label),Flag.optional);
const length=(axis:string)=>Flag.Finite(axis).pipe(Flag.withDescription("Printed "+axis+" in the selected unit."),Flag.optional);
const value=Option.getOrUndefined;

export const fitCommand=Command.make("fit",{
  product:Argument.String("product").pipe(Argument.withDescription("A product id from search.")),
  size:Flag.String("size").pipe(Flag.withDescription("Only this size; repeat for more (default: every size)."),Flag.atLeast(0)),
  color:text("color","Exact color name."),
  supplier:text("supplier","Supplier id."),
  provider:text("provider","Exact print provider name."),
  method:text("method","Print method, such as dtg. Use with --placement."),
  placement:text("placement","Where to print, such as front. Use with --method."),
  width:length("width"),height:length("height"),
  unit:text("unit","cm, mm, in or px. Defaults to cm."),
  pixelWidth:Flag.Int("pixel-width").pipe(Flag.withDescription("Original file width in pixels."),Flag.optional),
  pixelHeight:Flag.Int("pixel-height").pipe(Flag.withDescription("Original file height in pixels."),Flag.optional),
  additional:text("also","Other placements to check for conflicts, separated by commas."),
}, config=>withSession(session=>Effect.gen(function*(){
  const width=value(config.width),height=value(config.height),unit=value(config.unit);
  const x=value(config.pixelWidth),y=value(config.pixelHeight);
  const filePixels=x===undefined&&y===undefined ? undefined:{width:x,height:y};
  const method=value(config.method),placement=value(config.placement);
  const additional = value(config.additional)?.split(",").map(part => part.trim()).filter(Boolean);
  const input=yield* parseInput(tool.inputSchema,{
    canonicalProductId:config.product,
    destination:session.destination,currency:session.currency,limit:session.globals.limit,offset:session.globals.offset,
    supplierId:value(config.supplier),provider:value(config.provider),
    print:method===undefined && placement===undefined ? undefined:{method,placement},
    sizes:config.size.length===0?undefined:config.size,
    color:value(config.color),additionalPlacements:additional?.length ? additional : undefined,
    design:width===undefined && height===undefined && !filePixels && unit===undefined?undefined:{width,height,unit:unit??(width===undefined && height===undefined?undefined:"cm"),filePixels},
  });
  const reply=yield* session.api.call("check_design_fit",input);
  yield* present(session,reply,tool.outputSchema.options[0],data=>{
    const lines=[
      [data.canonicalProductId,data.color,data.print?.method.toUpperCase(),data.print?.placement,data.destination,data.currency].filter(Boolean).join(" · "),
      data.answer,
      renderTable(["PRINTER","SIZE","AREA (mm)","EXPORT (px)","ROOM","FILE","STOCK","TOTAL","NOTES"].map(header=>({header})),
        data.rows.map(r=>({cells:[
          r.provider ? r.provider+" ("+r.supplierId+")":r.supplierId, r.size,
          r.areaMm?r.areaMm.width+" × "+r.areaMm.height:"unknown",r.exportFile?r.exportFile.widthPx+" × "+r.exportFile.heightPx:"not confirmed",r.room??"-",r.file??"-",r.stock,
          money(r.quote?.deliveredTotal,data.currency),
          [r.scalingWarning && "may resize", r.minimumDpi && r.minimumDpi+" DPI min",r.conflicts.length>0&&"conflicts with "+r.conflicts.join(", ")].filter(Boolean).join(" · ")
        ]})),session.style.dim),
      data.additionalPlacements.length ? "Confirm combined placements and prices with the printer." : "One item plus shipping, before duty and tax.",
      data.url,
    ];
    if(data.nextOffset!==null)lines.push("More with --offset "+data.nextOffset);
    return lines.join("\n");
  });
}))).pipe(Command.withDescription("Get the file size to export at each supplier, and check whether your file or printed size fits."));
