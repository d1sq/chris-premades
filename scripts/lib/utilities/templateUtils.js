import {genericUtils} from '../../utils.js';
// v14 port: MeasuredTemplate was removed. All "template" references in this file now mean
// a Region document (foundry.documents.RegionDocument). API surface kept the same names
// where possible (getTokensInTemplate etc.) so call sites don't have to all change at once.
// New name aliases (getTokensInRegion, getRegionsContainingToken) are exported alongside.
function getTokensInShape(shape, scene, {x: offsetX, y: offsetY}={x: 0, y: 0}) {
    let tokens = new Set();
    if (!shape && !scene) return tokens;
    let sceneTokens = scene.tokens;
    for (let token of sceneTokens) {
        let pointCollisions = getTokenPoints(token)
            .map(i => ({x: i.x - offsetX, y: i.y - offsetY}))
            .filter(i => shape.contains(i.x, i.y));
        for (let point of pointCollisions) {
            if (shape.getBounds().pointIsOn(point)) continue;
            tokens.add(token.object);
            break;
        }
    }
    return tokens;
}
function getTokensInTemplate(template) {
    return getTokensInRegion(template);
}
function getTokensInRegion(region) {
    let result = new Set();
    if (!region?.tokens) return result;
    for (let tokenDoc of region.tokens) {
        if (tokenDoc.object) result.add(tokenDoc.object);
    }
    return result;
}
function getTemplatesInToken(token) {
    return getRegionsContainingToken(token);
}
function getRegionsContainingToken(token) {
    let regions = new Set();
    let scene = token?.document?.parent;
    if (!scene?.regions) return regions;
    let pointsToTest = getTokenPoints(token.document);
    let elevation = token.document.elevation ?? 0;
    for (let region of scene.regions) {
        if (pointsToTest.some(p => region.testPoint({x: p.x, y: p.y, elevation}))) {
            regions.add(region);
        }
    }
    return regions;
}
function getTokenPoints(token) {
    let points = [];
    let grid = token.parent?.grid;
    if (!grid) return points;
    if (!grid.isGridless)
        return token.getOccupiedGridSpaceOffsets().map(i => grid.getCenterPoint(i));
    let startX = token.width >= 1 ? 0.5 : (token.width / 2);
    let startY = token.height >= 1 ? 0.5 : (token.height / 2);
    for (let dx = startX; dx < token.width; dx++) {
        for (let dy = startY; dy < token.height; dy++) {
            points.push({
                x: token.x + dx * grid.size,
                y: token.y + dy * grid.size
            });
        }
    }
    return points;
}
function findGrids(A, B, region) {
    // v14: walk a ray and collect grid cells whose center point is inside the Region.
    let locations = new Set();
    let scene = region?.parent;
    if (!scene) return locations;
    let ray = new foundry.canvas.geometry.Ray(A, B);
    if (!ray.distance) return locations;
    let gridCenter = scene.grid.size / 2;
    let spacer = scene.grid.type === CONST.GRID_TYPES.SQUARE ? 1.41 : 1;
    let nMax = Math.max(Math.floor(ray.distance / (spacer * Math.min(scene.grid.sizeX, scene.grid.sizeY))), 1);
    let tMax = Array.fromRange(nMax + 1).map(t => t / nMax);
    let prior = null;
    for (let [i, t] of tMax.entries()) {
        let [r0, c0] = (i === 0) ? [null, null] : prior;
        let {i: r1, j: c1} = scene.grid.getOffset(ray.project(t));
        if (r0 === r1 && c0 === c1) continue;
        let {x: x1, y: y1} = scene.grid.getTopLeftPoint({i: r1, j: c1});
        if (region.testPoint({x: x1 + gridCenter, y: y1 + gridCenter, elevation: 0})) {
            locations.add({x: x1, y: y1});
        }
        prior = [r1, c1];
        if (i === 0) continue;
        if (!scene.grid.testAdjacency({i: r0, j: c0}, {i: r1, j: c1})) {
            let th = tMax[i - 1] + (0.5 / nMax);
            let {x: xh, y: yh} = scene.grid.getTopLeftPoint(ray.project(th));
            if (region.testPoint({x: xh + gridCenter, y: yh + gridCenter, elevation: 0})) {
                locations.add({x: xh, y: yh});
            }
        }
    }
    return locations;
}
function getCastData(region) {
    return region?.flags?.['chris-premades']?.castData;
}
function getCastLevel(region) {
    return getCastData(region)?.castLevel;
}
function getBaseLevel(region) {
    return getCastData(region)?.baseLevel;
}
async function setCastData(region, data) {
    await region.setFlag('chris-premades', 'castData', data);
}
async function setCastLevel(region, level) {
    let data = getCastData(region) ?? {};
    data.castLevel = level;
    await setCastData(region, data);
}
async function setBaseLevel(region, level) {
    let data = getCastData(region) ?? {};
    data.baseLevel = level;
    await setCastData(region, data);
}
function getSaveDC(region) {
    return getCastData(region)?.saveDC;
}
async function setSaveDC(region, dc) {
    let data = getCastData(region) ?? {};
    data.saveDC = dc;
    await setCastData(region, data);
}
function getName(region) {
    return region?.flags?.['chris-premades']?.template?.name ?? genericUtils.translate('CHRISPREMADES.Template.UnknownTemplate');
}
async function setName(region, name) {
    await region.setFlag('chris-premades', 'template.name', name);
}
async function placeTemplate(templateData, returnTokens=false) {
    // v14 TODO: MeasuredTemplate is gone. dnd5e exposes a Region-based ability template
    // helper but its exact API/name in v5.3+ is not yet wired in here. The previous
    // implementation called `new game.dnd5e.canvas.AbilityTemplate(templateDoc).drawPreview()`.
    // Until a confirmed v14 helper is available, surface a clear runtime error so callers
    // know the spell needs a region-based replacement, rather than failing silently.
    throw new Error('chris-premades v14: placeTemplate requires a Region-based ability template helper that has not been wired up yet. The original MeasuredTemplate workflow is removed in Foundry v14.');
}
function rayIntersectsTemplate(region, ray) {
    return getIntersections(region, ray.A, ray.B, true);
}
function getIntersections(region, A, B, boolOnly = false) {
    // v14: Region exposes `polygons` (the computed boundary polygons of all shapes).
    // Walk every polygon's edges for segment intersection.
    let polygons = region?.polygons;
    if (!polygons?.length) {
        if (boolOnly) return false;
        return [];
    }
    let intersections = [];
    for (let poly of polygons) {
        let pts = poly.points;
        if (!pts?.length) continue;
        for (let i = 0; i < pts.length; i += 2) {
            let curr = {x: pts[i], y: pts[i + 1]};
            let next = {x: pts[(i + 2) % pts.length], y: pts[(i + 3) % pts.length]};
            if (foundry.utils.lineSegmentIntersects(A, B, curr, next)) {
                if (boolOnly) return true;
                intersections.push(foundry.utils.lineLineIntersection(A, B, curr, next));
            }
        }
    }
    if (boolOnly) return false;
    return intersections;
}
async function getSourceActor(region) {
    return (await fromUuid(region?.flags?.dnd5e?.origin))?.parent;
}
function overlap(region1, region2) {
    // v14: walk polygons of region1 and region2 and check for intersection.
    let polys1 = region1?.polygons;
    let polys2 = region2?.polygons;
    if (!polys1?.length || !polys2?.length) return false;
    for (let p1 of polys1) {
        for (let p2 of polys2) {
            if (p1.intersectPolygon(p2).points.length > 0) return true;
        }
    }
    return false;
}
async function attachToTemplate(region, uuidsToAttach) {
    let currAttached = region.flags?.['chris-premades']?.attached?.attachedEntityUuids ?? [];
    await genericUtils.update(region, {
        flags: {
            'chris-premades': {
                attached: {
                    attachedEntityUuids: currAttached.concat(...uuidsToAttach)
                }
            }
        }
    });
}
export let templateUtils = {
    getTokensInShape,
    getTokensInTemplate,
    getTokensInRegion,
    getTemplatesInToken,
    getRegionsContainingToken,
    findGrids,
    getCastData,
    getCastLevel,
    getBaseLevel,
    setCastData,
    setCastLevel,
    setBaseLevel,
    getSaveDC,
    setSaveDC,
    getName,
    setName,
    placeTemplate,
    rayIntersectsTemplate,
    getIntersections,
    getSourceActor,
    overlap,
    attachToTemplate
};
