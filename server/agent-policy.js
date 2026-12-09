export function selectAllowedTool(call,tools,allowedNames){if(!call||typeof call.name!=='string'||!allowedNames.includes(call.name))return null;return tools.find(item=>item.name===call.name)||null;}
