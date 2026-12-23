BASE32 = "0123456789bcdefghjkmnpqrstuvwxyz"


def encode(latitude, longitude, precision=4):
    lat_range, lon_range = [-90.0, 90.0], [-180.0, 180.0]
    bits, value, even = 0, 0, True
    out = []
    while len(out) < precision:
        bounds = lon_range if even else lat_range
        coordinate = longitude if even else latitude
        midpoint = (bounds[0] + bounds[1]) / 2
        value <<= 1
        if coordinate >= midpoint:
            value |= 1
            bounds[0] = midpoint
        else:
            bounds[1] = midpoint
        even = not even
        bits += 1
        if bits == 5:
            out.append(BASE32[value])
            bits, value = 0, 0
    return "".join(out)


def covering_cells(west, south, east, north, precision=4):
    # Half-cell sampling guarantees every intersected cell is visited, including boundaries.
    lat_step, lon_step = 180 / (2 ** ((precision * 5 + 1) // 2)) / 2, 360 / (2 ** ((precision * 5) // 2)) / 2
    cells = set()
    lat = south
    while lat <= north + 1e-10:
        lon = west
        while lon <= east + 1e-10:
            cells.add(encode(min(90, max(-90, lat)), min(180, max(-180, lon)), precision))
            lon += lon_step
        lon = east
        # Explicitly visit far edges when the dimensions are not an exact multiple.
        while lon >= west - 1e-10:
            cells.add(encode(min(90, max(-90, lat)), min(180, max(-180, lon)), precision))
            lon -= lon_step
        lat += lat_step
    lat = north
    lon = west
    while lon <= east + 1e-10:
        cells.add(encode(min(90, max(-90, lat)), min(180, max(-180, lon)), precision))
        lon += lon_step
    return cells
